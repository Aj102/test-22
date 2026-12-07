import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const FUNCTION_VERSION = "v3-gender-options";
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type TeacherPayload = {
  fname?: unknown;
  mname?: unknown;
  lname?: unknown;
  email?: unknown;
  bdate?: unknown;
  gender?: unknown;
  sex?: unknown;
  identityConfirmed?: unknown;
  validHours?: unknown;
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

function cleanText(value: unknown, maxLength: number) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function validBirthDate(value: string) {
  if (!value) return true;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [, year, month, day] = match;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime())
    && date.getUTCFullYear() === Number(year)
    && date.getUTCMonth() + 1 === Number(month)
    && date.getUTCDate() === Number(day)
    && Number(year) >= 1900
    && date <= new Date();
}

function temporaryPassword() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const token = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  return `Cfsi!${token}A9`;
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const authHeader = req.headers.get("Authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!token) {
    return json({ error: "Sign in again. The admin session token was not sent." }, 401);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const anonKey = req.headers.get("apikey")
    || Deno.env.get("SUPABASE_PUBLISHABLE_KEY")
    || Deno.env.get("SUPABASE_ANON_KEY")
    || "";
  const serviceKey = Deno.env.get("SUPABASE_SECRET_KEY")
    || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")
    || "";
  if (!supabaseUrl || !anonKey || !serviceKey) {
    return json({ error: "Teacher account provisioning is not configured." }, 500);
  }

  let payload: TeacherPayload;
  try {
    payload = await req.json();
  } catch {
    return json({ error: "Invalid request body." }, 400);
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return json({ error: "Invalid request body." }, 400);
  }

  const fname = cleanText(payload.fname, 80);
  const mname = cleanText(payload.mname, 80);
  const lname = cleanText(payload.lname, 80);
  const email = cleanText(payload.email, 254).toLowerCase();
  const bdate = cleanText(payload.bdate, 10);
  const gender = cleanText(payload.gender ?? payload.sex, 20);
  const validHours = Number(payload.validHours ?? 168);

  if (!fname || !lname || !EMAIL_PATTERN.test(email)) {
    return json({ error: "Enter the teacher's first name, last name, and valid email address." }, 400);
  }
  if (!validBirthDate(bdate)) {
    return json({ error: "Enter a real date of birth in YYYY-MM-DD format." }, 400);
  }
  if (gender && !["Male", "Female", "Others"].includes(gender)) {
    return json({ error: "Gender must be Male, Female, or Others." }, 400);
  }
  if (!Number.isInteger(validHours) || validHours < 1 || validHours > 720) {
    return json({ error: "Invite validity must be between 1 hour and 30 days." }, 400);
  }
  if (payload.identityConfirmed !== true) {
    return json({ error: "Confirm that you verified this teacher before creating the account." }, 400);
  }

  const caller = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: authHeader } },
  });
  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // Verify the admin's access token with the service client. A freshly created
  // client has no local session, so caller.auth.getUser() would fail here.
  const { data: callerData, error: callerError } = await admin.auth.getUser(token);
  const callerUser = callerData.user;
  if (callerError || !callerUser) {
    console.error("Teacher provisioning auth failed:", callerError?.message || "No user returned");
    return json({ error: "Your session is invalid or expired. Sign out and sign in again." }, 401);
  }

  const { data: callerProfile, error: profileError } = await admin
    .from("profiles")
    .select("role, must_change_password")
    .eq("id", callerUser.id)
    .maybeSingle();

  if (profileError) {
    console.error("Teacher provisioning profile lookup failed:", profileError);
    return json({
      error: "Could not read the admin profile. Make sure access_permissions.sql has been run.",
    }, 500);
  }
  if (!callerProfile || callerProfile.role !== "admin") {
    return json({
      error: callerProfile?.role
        ? `This account is not an admin (current role: ${callerProfile.role}).`
        : "This account has no profile. Run the admin promotion SQL.",
    }, 403);
  }
  if (callerProfile.must_change_password === true) {
    return json({ error: "Change your temporary password before creating teacher accounts." }, 403);
  }

  const { data: invite, error: inviteError } = await caller.rpc("generate_teacher_invite", {
    p_valid_hours: validHours,
  });
  if (inviteError || !invite?.id || !invite?.code) {
    return json({ error: inviteError?.message || "Could not prepare the teacher account." }, 500);
  }

  const password = temporaryPassword();
  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: {
      role: "teacher",
      teacher_invite_code: invite.code,
      fname,
      mname,
      lname,
      bdate: bdate || null,
      gender,
      // `sex` is kept for the existing profiles column/trigger.
      sex: gender,
      must_change_password: true,
      provisioned_by_admin: callerUser.id,
    },
  });

  if (createError || !created.user) {
    const { error: rollbackError } = await admin
      .from("teacher_invites")
      .update({ revoked_at: new Date().toISOString() })
      .eq("id", invite.id)
      .is("used_at", null);

    const message = createError?.message || "Could not create the teacher account.";
    const duplicate = /already|exists|registered|duplicate/i.test(message);
    console.error("Teacher account creation failed:", message);
    if (rollbackError) {
      console.error("Teacher invite rollback failed:", rollbackError);
      return json({
        error: `${duplicate ? "An account with this email address already exists." : "Could not create the teacher account."} The invite is still active; please revoke it from the dashboard.`,
      }, duplicate ? 409 : 500);
    }
    if (duplicate) {
      return json({ error: "An account with this email address already exists." }, 409);
    }
    return json({ error: "Could not create the teacher account. Please try again." }, 500);
  }

  return json({
    success: true,
    version: FUNCTION_VERSION,
    userId: created.user.id,
    email,
    name: [fname, mname, lname].filter(Boolean).join(" "),
    temporaryPassword: password,
    mustChangePassword: true,
  });
});
