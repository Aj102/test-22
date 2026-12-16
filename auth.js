/* =====================================================
   CFSI Student Portfolio - Supabase Backend Connection
   teams-integration v1
   ===================================================== */
const SUPABASE_URL = 'https://tgwmeyxtgdlljyrqfopb.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_KlBEnbQhLJB7_7q27FvrLg_Mt4HIL3X';
const BUCKET = 'uploads';

const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

/* ---------- helpers ---------- */
function esc(v) {
    return String(v ?? '').replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
}

function normalizeStrand(v) {
    const text = String(v ?? '').trim();
    return text.toUpperCase() === 'HUMMS' ? 'HUMSS' : text;
}

/* "Maria Reyes Santos" -> "Maria R. Santos" */
function nameWithMiddleInitial(fname, mname, lname) {
    const initial = String(mname || '').trim().charAt(0).toUpperCase();
    return [fname, initial ? `${initial}.` : '', lname]
        .map(part => String(part || '').trim())
        .filter(Boolean)
        .join(' ');
}

function safeUrl(u) {
    try {
        const x = new URL(u);
        return (x.protocol === 'http:' || x.protocol === 'https:') ? x.href : '';
    } catch { return ''; }
}

function fmtDate(iso) {
    return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' });
}

function downloadUrl(url, name) {
    return url.includes('/storage/v1/object/public/')
        ? `${url}?download=${encodeURIComponent(name || 'file')}`
        : url;
}

function inferSubjectFromProject(r) {
    if (r.subject && String(r.subject).trim() !== '') return r.subject.trim();
    const tags = (r.tags || []).filter(t => !/^reflect:/i.test(String(t))).join(' ').toLowerCase();
    const text = `${r.title || ''} ${r.description || ''} ${tags}`.toLowerCase();
    if (text.includes('research') || text.includes('capstone') || text.includes('manuscript') || r.category === 'pdf') {
        return 'Research & Capstone';
    }
    if (text.includes('art') || text.includes('design') || text.includes('animation') || text.includes('video') || r.category === 'image' || r.category === 'video') {
        return 'Visual Arts & Media';
    }
    if (text.includes('business') || text.includes('entrepreneur') || text.includes('plan')) {
        return 'Entrepreneurship';
    }
    if (text.includes('science') || text.includes('hazard') || text.includes('biology') || text.includes('physics')) {
        return 'Science & STEM';
    }
    return 'Coding & ICT';
}

/* ---------- academic terms (DepEd calendars) ---------- */
// SY 2025–2026: two semesters (DepEd Order No. 12, s. 2025).
// SY 2026–2027: three terms (DepEd Order No. 009, s. 2026).
// Break periods are attached to the term that just ended so every upload
// date resolves to a label.
const CFSI_TERM_CALENDARS = [
    {
        schoolYear: 'SY 2025–2026',
        terms: [
            { label: '1st Sem', start: '2025-06-16', end: '2025-11-02' },
            { label: '2nd Sem', start: '2025-11-03', end: '2026-06-07' }
        ]
    },
    {
        schoolYear: 'SY 2026–2027',
        terms: [
            { label: 'Term 1', start: '2026-06-08', end: '2026-09-15' },
            { label: 'Term 2', start: '2026-09-16', end: '2027-01-03' },
            { label: 'Term 3', start: '2027-01-04', end: '2027-06-07' }
        ]
    }
];

function localDateKey(date) {
    const pad = n => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function academicTermForDate(date) {
    if (!(date instanceof Date) || isNaN(date.getTime())) return '';
    const key = localDateKey(date);
    for (const calendar of CFSI_TERM_CALENDARS) {
        for (const term of calendar.terms) {
            if (key >= term.start && key <= term.end) {
                return `${calendar.schoolYear} • ${term.label}`;
            }
        }
    }
    return '';
}

function currentAcademicTerm(date = new Date()) {
    return academicTermForDate(date) || fallbackAcademicTerm(date);
}

function fallbackAcademicTerm(date) {
    if (!(date instanceof Date) || isNaN(date.getTime())) return '';
    const year = date.getFullYear();
    const month = date.getMonth() + 1;
    return month >= 6
        ? `SY ${year}–${year + 1} • 1st Sem`
        : `SY ${year - 1}–${year} • 2nd Sem`;
}

function academicTermOptions() {
    const options = [];
    CFSI_TERM_CALENDARS.forEach(calendar => {
        calendar.terms.forEach(term => {
            options.push(`${calendar.schoolYear} • ${term.label}`);
        });
    });
    return options.reverse();
}

function academicTermRank(term) {
    const text = String(term || '');
    const year = text.match(/SY\s*(\d{4})/i);
    const ordinal = text.match(/(?:term|sem)\s*([123])/i) || text.match(/([123])(?:st|nd|rd|th)\s*sem/i);
    return (year ? Number(year[1]) : 0) * 10 + (ordinal ? Number(ordinal[1]) : 0);
}

function inferTermFromProject(r) {
    const stored = r.term && String(r.term).trim() ? String(r.term).trim() : '';
    const legacyTrimesterYear = /^SY\s*2026\s*[–-]\s*2027\s*•\s*[12](?:st|nd)\s*Sem$/i.test(stored);

    if (stored && !legacyTrimesterYear) return stored;

    if (r.created_at) {
        const created = new Date(r.created_at);
        const inferred = academicTermForDate(created) || fallbackAcademicTerm(created);
        if (inferred) return inferred;
    }

    return stored || currentAcademicTerm();
}

/* ---------- guided portfolio reflections ---------- */
function decodeReflectionTag(tag) {
    if (!/^reflect:/i.test(String(tag || ''))) return null;
    try {
        const bin = atob(String(tag).slice(8));
        const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
        return JSON.parse(new TextDecoder().decode(bytes));
    } catch { return null; }
}

function normalizeReflection(value) {
    let data = value;
    if (typeof data === 'string') {
        try { data = JSON.parse(data); } catch { return []; }
    }
    if (!Array.isArray(data)) return [];
    const out = [];
    data.forEach(entry => {
        if (!entry) return;
        const prompt = String(entry.prompt ?? entry.q ?? entry[0] ?? '').trim();
        const answer = String(entry.answer ?? entry.a ?? entry[1] ?? '').trim();
        if (prompt && answer) out.push({ prompt, answer });
    });
    return out;
}

function parseProjectReflection(r) {
    const direct = normalizeReflection(r.reflection);
    if (direct.length) return direct;
    for (const tag of (r.tags || [])) {
        const list = normalizeReflection(decodeReflectionTag(tag));
        if (list.length) return list;
    }
    return [];
}

function reflectionBlockHtml(reflection) {
    const list = normalizeReflection(reflection);
    if (!list.length) return '';
    return `
        <div class="reflection-title"><i class="fa-solid fa-compass"></i> Guided Reflection</div>
        ${list.map(r => `
            <div class="reflection-entry">
                <p class="reflection-q">${esc(r.prompt)}</p>
                <p class="reflection-a">${esc(r.answer)}</p>
            </div>`).join('')}`;
}

/* ---------- session ---------- */
function getCachedRole() {
    try {
        const projectRef = new URL(SUPABASE_URL).hostname.split('.')[0];
        const stored = JSON.parse(localStorage.getItem(`sb-${projectRef}-auth-token`));
        const role = stored?.currentSession?.user?.user_metadata?.role
            || stored?.user?.user_metadata?.role;
        return role === 'student' || role === 'parent' || role === 'teacher' || role === 'admin' ? role : '';
    } catch (error) {
        return '';
    }
}

async function getUser() {
    const { data, error } = await sb.auth.getSession();
    if (error) throw new Error(error.message || 'Could not verify your session.');
    return data.session ? data.session.user : null;
}

async function getMyProfile() {
    const user = await getUser();
    if (!user) return null;

    const { data, error } = await sb
        .from('profiles')
        .select('*')
        .eq('id', user.id)
        .maybeSingle();

    if (error) {
        console.warn('Could not load the account profile:', error);
        return null;
    }
    if (!data) return null;

    const meta = user.user_metadata || {};
    return {
        ...data,
        mname: data.mname || meta.mname || '',
        strand: normalizeStrand(data.strand),
        gender: data.gender ?? data.sex ?? ''
    };
}

function redirectToProfileError() {
    window.location.replace('login.html?error=profile');
}

async function requireProfile(options = {}) {
    const user = await getUser();
    if (!user) { window.location.href = 'login.html'; return null; }

    const profile = await getMyProfile();
    if (!profile) {
        redirectToProfileError();
        return null;
    }

    if (!options.allowPasswordChange && profile.must_change_password === true) {
        window.location.replace('ChangePassword.html');
        return null;
    }

    return { user, profile };
}

async function logoutAccount() {
    const { error } = await sb.auth.signOut();
    if (error) throw new Error(error.message || 'Could not log out. Please try again.');
}

/* ---------- sign up / log in ---------- */
function normalizeStudentInviteCode(code) {
    return String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

const STUDENT_INVITE_PATTERN = /^STU[0-9A-F]{24}$/;

async function getStudentRegistrationStatus() {
    const { data, error } = await sb.rpc('student_registration_status');
    if (error) throw new Error(error.message || 'Could not verify student registration status.');
    return data || { open: true };
}

async function setStudentRegistrationOpen(open) {
    const { data, error } = await sb.rpc('set_student_registration_open', { p_open: !!open });
    if (error) throw new Error(error.message || 'Could not update student registration.');
    return data;
}

async function checkStudentInvite(code, profile = {}) {
    const normalized = normalizeStudentInviteCode(code);
    const { data, error } = await sb.rpc('check_student_invite', {
        p_code: normalized,
        p_grade: profile.grade || null,
        p_strand: profile.strand || null,
        p_section: profile.section || null
    });
    if (error) throw new Error(error.message || 'Could not verify the Student Invite / Class Code.');
    return data || { valid: false, message: 'Enter a valid Student Invite / Class Code.' };
}

async function generateStudentInvite(options = {}) {
    const { data, error } = await sb.rpc('generate_student_invite', {
        p_valid_hours: Number(options.validHours || 168),
        p_max_uses: Number(options.maxUses || 1),
        p_grade: options.grade || null,
        p_strand: options.strand || null,
        p_section: options.section || null
    });
    if (error) throw new Error(error.message || 'Could not generate a Student Invite / Class Code.');
    return data;
}

async function listStudentInvites() {
    const { data, error } = await sb.rpc('admin_student_invites');
    if (error) throw new Error(error.message || 'Could not load Student Invite / Class Codes.');
    return data || [];
}

async function revokeStudentInvite(inviteId) {
    const { data, error } = await sb.rpc('revoke_student_invite', { p_invite_id: inviteId });
    if (error) throw new Error(error.message || 'Could not revoke the Student Invite / Class Code.');
    return data;
}

/* ---------- name quality check ---------- */
const NAME_TITLE_WORDS = new Set([
    'mr', 'mrs', 'ms', 'miss', 'mister', 'madam', 'maam', 'mam',
    'sir', 'dr', 'doctor', 'engr', 'engineer', 'prof', 'professor',
    'hon', 'rev', 'ate', 'kuya', 'teacher'
]);
const NAME_SUFFIX_WORDS = new Set(['jr', 'sr', 'ii', 'iii', 'iv']);
const NAME_FILLER_WORDS = new Set([
    'lol', 'lmao', 'haha', 'hehe', 'test', 'testing', 'sample', 'admin',
    'user', 'guest', 'unknown', 'none', 'na', 'lng', 'lang', 'po', 'please'
]);

/* Keeps a name part short, clear and real: letters only, no titles and no extra words. */
function assertProperNamePart(value, label, options = {}) {
    const optional = options.optional === true;
    const maxWords = options.maxWords || 3;
    const text = String(value || '').replace(/\s+/g, ' ').trim();

    if (!text) {
        if (optional) return '';
        throw new Error(`Enter your ${label}.`);
    }
    if (text.length > 40) {
        throw new Error(`Your ${label} is too long. Use 40 letters or fewer.`);
    }
    if (/[^A-Za-z\u00C0-\u024F\u1E00-\u1EFF .'-]/.test(text)) {
        throw new Error(`Use letters only in your ${label}. Remove numbers, emoji and symbols.`);
    }

    const words = text.replace(/\./g, ' ').split(/[\s-]+/).filter(Boolean);
    if (!words.length) {
        if (optional) return '';
        throw new Error(`Enter your ${label}.`);
    }
    if (words.length > maxWords) {
        throw new Error(`Enter only your ${label}. Remove the extra words.`);
    }

    const lowerWords = words.map(w => w.toLowerCase());
    if (lowerWords.some(w => NAME_TITLE_WORDS.has(w))) {
        throw new Error(`Do not add a title like Mr., Mrs., Sir or Ate in your ${label}.`);
    }
    if (lowerWords.some(w => NAME_FILLER_WORDS.has(w))) {
        throw new Error(`Enter your real ${label}. Do not add extra words or placeholder text.`);
    }
    if (!options.allowSuffix && lowerWords.some(w => NAME_SUFFIX_WORDS.has(w))) {
        throw new Error(`Enter only your ${label}. Put Jr. or Sr. in your last name.`);
    }
    if (/([A-Za-z])\1{3,}/.test(text)) {
        throw new Error(`Enter your real ${label}. This does not look like a name.`);
    }
    if (new Set(lowerWords).size !== lowerWords.length) {
        throw new Error(`Remove the repeated word in your ${label}.`);
    }

    const isMiddle = label === 'middle name';
    for (const word of lowerWords) {
        if (isMiddle && word.length === 1) continue;
        if (NAME_SUFFIX_WORDS.has(word) && options.allowSuffix) continue;
        if (word.length < 2) {
            throw new Error(`Enter only your ${label}. Remove the extra words.`);
        }
        if (word.length >= 5 && !/[aeiouy\u00E0-\u00FF]/i.test(word)) {
            throw new Error(`Enter your real ${label}. "${word}" does not look like a name.`);
        }
    }

    if (typeof looksLikeGibberish === 'function' && looksLikeGibberish(text)) {
        throw new Error(`Enter your real ${label}. This does not look like a name.`);
    }

    return text;
}

/* Checks and cleans the three name parts before an account is created. */
function assertProperProfileName(profile) {
    profile.fname = assertProperNamePart(profile.fname, 'first name', { maxWords: 3 });
    profile.mname = assertProperNamePart(profile.mname, 'middle name', { optional: true, maxWords: 2 });
    profile.lname = assertProperNamePart(profile.lname, 'last name', { maxWords: 3, allowSuffix: true });
    return profile;
}

/* ---------- live name checker (sign-up and edit profile) ---------- */
function ensureNameCheckStyles() {
    if (document.getElementById('name-check-style')) return;
    const style = document.createElement('style');
    style.id = 'name-check-style';
    style.textContent = `
        .name-check-hint {
            display: block;
            margin: 6px 0 10px;
            font-size: 12px;
            line-height: 1.4;
            font-weight: 500;
            text-align: left;
        }
        .name-check-hint[hidden] { display: none; }
        .name-check-hint.is-bad { color: #b91c1c; }
        .name-check-hint.is-ok { color: #15803d; }
        html[data-mode="dark"] .name-check-hint.is-bad { color: #fca5a5; }
        html[data-mode="dark"] .name-check-hint.is-ok { color: #86efac; }
    `;
    document.head.appendChild(style);
}

/* Shows a safety-style note under each name input while the user types.
   fields: [{ key, input, label, options }] where input is an id or element.
   options.excludeId: own user id so a profile edit does not flag its own name. */
function attachLiveNameChecker(fields, options = {}) {
    if (!Array.isArray(fields) || !fields.length) return;
    ensureNameCheckStyles();

    const entries = fields.map(field => {
        const input = field.input && field.input.nodeType === 1
            ? field.input
            : document.getElementById(field.input);
        if (!input) return null;
        let hint = input.nextElementSibling;
        if (!hint || !hint.classList.contains('name-check-hint')) {
            hint = document.createElement('div');
            hint.className = 'name-check-hint';
            hint.setAttribute('role', 'status');
            hint.setAttribute('aria-live', 'polite');
            hint.hidden = true;
            input.insertAdjacentElement('afterend', hint);
        }
        return {
            key: field.key || input.id,
            input,
            hint,
            label: field.label || 'name',
            partOptions: field.options || {},
            optional: !!(field.options && field.options.optional),
            touched: false
        };
    }).filter(Boolean);
    if (!entries.length) return;

    const clean = value => String(value || '').replace(/\s+/g, ' ').trim();

    function partMessage(entry, value) {
        if (!value) return entry.optional ? '' : `Enter your ${entry.label}.`;
        try {
            assertProperNamePart(value, entry.label, entry.partOptions);
        } catch (error) {
            return error.message || `Enter your real ${entry.label}.`;
        }
        if (typeof inspectTextSafety === 'function') {
            try {
                const local = inspectTextSafety(value, {
                    context: 'name',
                    allowShort: entry.label === 'middle name'
                });
                if (local && local.flagged && Array.isArray(local.reasons) && local.reasons.length) {
                    return local.reasons[0];
                }
            } catch (error) { /* the safety check is optional here */ }
        }
        return '';
    }

    function hideHint(entry) {
        entry.hint.hidden = true;
        entry.hint.textContent = '';
        entry.hint.className = 'name-check-hint';
        entry.input.removeAttribute('aria-invalid');
    }

    function showHint(entry, message, ok) {
        if (!message) { hideHint(entry); return; }
        entry.hint.hidden = false;
        entry.hint.textContent = message;
        entry.hint.className = `name-check-hint ${ok ? 'is-ok' : 'is-bad'}`;
        if (ok) entry.input.removeAttribute('aria-invalid');
        else entry.input.setAttribute('aria-invalid', 'true');
    }

    let runToken = 0;
    async function runCheck(includeUnique) {
        const token = ++runToken;
        const profile = {};
        let allValid = true;
        let firstBadEntry = null;

        for (const entry of entries) {
            const value = clean(entry.input.value);
            profile[entry.key] = value;
            const message = partMessage(entry, value);
            if (message) {
                allValid = false;
                if (!firstBadEntry) firstBadEntry = entry;
                if (value || entry.touched) showHint(entry, message, false);
                else hideHint(entry);
            } else if (!value) {
                hideHint(entry);
                if (entry.touched) allValid = false;
            } else {
                showHint(entry, 'Looks like a proper name.', true);
            }
        }

        if (!includeUnique || !allValid) return;
        try {
            const excludeId = typeof options.excludeId === 'function'
                ? options.excludeId()
                : options.excludeId;
            await assertNameIsFree(profile, { excludeId: excludeId || null });
        } catch (error) {
            if (token !== runToken) return;
            const target = entries.find(e => e.key === 'lname') || entries[entries.length - 1];
            if (target) showHint(target, error.message, false);
        }
    }

    entries.forEach(entry => {
        let timer = null;
        entry.input.addEventListener('input', () => {
            if (entry.touched) {
                clearTimeout(timer);
                timer = setTimeout(() => { void runCheck(false); }, 250);
            } else if (entry.input.value.trim()) {
                clearTimeout(timer);
                timer = setTimeout(() => { void runCheck(false); }, 400);
            } else {
                hideHint(entry);
            }
        });
        entry.input.addEventListener('blur', () => {
            entry.touched = true;
            void runCheck(true);
        });
    });
}

async function assertNameIsFree(profile, options = {}) {
    try {
        const { data, error } = await sb.rpc('is_profile_name_taken', {
            p_fname: profile.fname || null,
            p_mname: profile.mname || null,
            p_lname: profile.lname || null,
            p_exclude: options.excludeId || null
        });
        if (error) return;
        if (data === true) {
            throw new Error('That name is already used by another account. Add your middle name or check your spelling.');
        }
    } catch (error) {
        if (/already used/i.test(error.message || '')) throw error;
    }
}

async function registerAccount(profile, password) {
    assertProperProfileName(profile);
    await assertNameIsFree(profile);
    const status = await getStudentRegistrationStatus();
    const inviteCode = normalizeStudentInviteCode(profile.studentInviteCode);

    if (!status.open) {
        if (!STUDENT_INVITE_PATTERN.test(inviteCode)) {
            throw new Error('Student registration is closed. Enter a valid Student Invite / Class Code from your school admin.');
        }

        const invite = await checkStudentInvite(inviteCode, profile);
        if (!invite.valid) {
            throw new Error(invite.message || 'Student code is invalid, expired, revoked, or has no remaining uses.');
        }
    }

    const { data, error } = await sb.auth.signUp({
        email: profile.email,
        password,
        options: {
            data: {
                role: 'student',
                student_invite_code: inviteCode,
                fname: profile.fname,
                mname: profile.mname || '',
                lname: profile.lname,
                bdate: profile.bdate,
                age: profile.age,
                // `sex` is kept for the existing profiles column/trigger.
                gender: profile.gender || profile.sex || '',
                sex: profile.gender || profile.sex || '',
                strand: profile.strand,
                grade: profile.grade,
                section: profile.section
            }
        }
    });
    if (error) throw new Error(error.message);
    if (!data.session) throw new Error('Account created. Please confirm your email, then log in.');

    ['fname', 'mname', 'lname', 'bdate', 'age', 'gender', 'sex', 'strandbtn', 'glbtn', 'secbtn', 'sebtn', 'studentInviteCode', 'cfsi_pending_signup']
        .forEach(k => localStorage.removeItem(k));
    return data.user;
}

/* ---------- password login ---------- */
const CFSI_SCHOOL_EMAIL_PATTERN = /^[a-z0-9._%+-]+@cfsieducation\.com$/i;

function isCfsiSchoolEmail(email) {
    return CFSI_SCHOOL_EMAIL_PATTERN.test(String(email || '').trim());
}

function loginDestForRole(role) {
    if (role === 'parent') return 'Parent.html';
    if (role === 'teacher') return 'Teacher.html';
    if (role === 'admin') return 'AdminDashboard.html';
    return 'Welcome.html';
}

function applyCachedRoleLinks() {
    const role = getCachedRole();
    if (role !== 'teacher' && role !== 'parent' && role !== 'admin') return;

    const href = loginDestForRole(role);
    document.querySelectorAll('a[href="Welcome.html"]').forEach(link => {
        link.href = href;
    });
}

document.addEventListener('DOMContentLoaded', applyCachedRoleLinks, { once: true });

async function loginAccount(identifier, password) {
    const email = String(identifier || '').trim().toLowerCase();
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw new Error('Incorrect email or password.');

    const signedIn = data.user ? { data: { user: data.user }, error: null } : await sb.auth.getUser();
    if (signedIn.error || !signedIn.data.user) {
        throw new Error('Could not verify your account. Please try again.');
    }
    const user = signedIn.data.user;
    const profile = await getMyProfile();
    if (!profile) {
        const { error: signOutError } = await sb.auth.signOut({ scope: 'local' });
        if (signOutError) console.warn('Could not clear the invalid local session:', signOutError);
        throw new Error('We could not verify your account profile. Please contact your school admin.');
    }

    const role = profile.role;
    const accountEmail = String(profile.email || user.email || email).trim().toLowerCase();

    if (role === 'student' && !isCfsiSchoolEmail(accountEmail)) {
        const { error: signOutError } = await sb.auth.signOut({ scope: 'local' });
        if (signOutError) console.warn('Could not clear the invalid local session:', signOutError);
        throw new Error('Student accounts require an @cfsieducation.com email. Ask your adviser to fix your account email.');
    }

    return { user, profile, role };
}

/* ---------- parent accounts & linking ---------- */
function normalizeParentCode(code) {
    return String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

async function getMyRole() {
    const profile = await getMyProfile();
    return profile ? profile.role : null;
}

async function registerParent(profile, password) {
    assertProperProfileName(profile);
    await assertNameIsFree(profile);
    const email = String(profile.email || '').trim().toLowerCase();
    const { data, error } = await sb.auth.signUp({
        email,
        password,
        options: {
            data: {
                role: 'parent',
                fname: profile.fname,
                mname: profile.mname || '',
                lname: profile.lname,
                bdate: profile.bdate || null,
                // `sex` is kept for the existing profiles column/trigger.
                gender: profile.gender || profile.sex || '',
                sex: profile.gender || profile.sex || ''
            }
        }
    });
    if (error) throw new Error(error.message);
    if (!data.session) throw new Error('Account created. Please confirm your email, then log in.');

    // The profiles row (including role) is created by the auth.users trigger.
    return data.user;
}

async function getParentLinkCode() {
    const { data, error } = await sb.rpc('ensure_parent_link_code');
    if (error) throw new Error(error.message || 'Could not load your Parent Link Code.');
    return data;
}

async function requestParentLink(code, message) {
    const normalized = normalizeParentCode(code);
    if (!normalized) throw new Error('Enter your child\'s Parent Link Code.');

    const { data, error } = await sb.rpc('request_parent_link', {
        p_code: normalized,
        p_message: message || null
    });
    if (error) throw new Error(error.message || 'Could not send the link request.');
    return data;
}

async function respondParentLink(linkId, approve) {
    const { data, error } = await sb.rpc('respond_parent_link', {
        p_link_id: linkId,
        p_approve: !!approve
    });
    if (error) throw new Error(error.message || 'Could not update this request.');
    return data;
}

async function revokeParentLink(linkId) {
    const { error } = await sb.rpc('revoke_parent_link', { p_link_id: linkId });
    if (error) throw new Error(error.message || 'Could not remove this link.');
}

async function getMyChildren() {
    const { data, error } = await sb.rpc('my_children');
    if (error) throw new Error(error.message || 'Could not load your children.');
    return data || [];
}

async function getMyParentLinks() {
    const { data, error } = await sb.rpc('my_parent_links');
    if (error) throw new Error(error.message || 'Could not load parent links.');
    return data || [];
}

/* ---------- teacher accounts ---------- */
function normalizeTeacherInviteCode(code) {
    return String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

const TEACHER_INVITE_PATTERN = /^TCH[0-9A-F]{24}$/;

async function checkTeacherInvite(code) {
    const normalized = normalizeTeacherInviteCode(code);
    const { data, error } = await sb.rpc('check_teacher_invite', { p_code: normalized });
    if (error) throw new Error(error.message || 'Could not verify the Teacher Invite Code.');
    return data || { valid: false, message: 'Enter a valid Teacher Invite Code.' };
}

async function registerTeacher(profile, password) {
    assertProperProfileName(profile);
    await assertNameIsFree(profile);
    const email = String(profile.email || '').trim().toLowerCase();
    const inviteCode = normalizeTeacherInviteCode(profile.inviteCode);

    if (!TEACHER_INVITE_PATTERN.test(inviteCode)) {
        throw new Error('Enter a valid Teacher Invite Code from your school admin.');
    }

    const invite = await checkTeacherInvite(inviteCode);
    if (!invite.valid) {
        throw new Error(invite.message || 'Teacher invite code is invalid, expired, revoked, or already used.');
    }

    const { data, error } = await sb.auth.signUp({
        email,
        password,
        options: {
            data: {
                role: 'teacher',
                teacher_invite_code: inviteCode,
                fname: profile.fname,
                mname: profile.mname || '',
                lname: profile.lname,
                bdate: profile.bdate || null,
                // `sex` is kept for the existing profiles column/trigger.
                gender: profile.gender || profile.sex || '',
                sex: profile.gender || profile.sex || ''
            }
        }
    });
    if (error) throw new Error(error.message);
    if (!data.session) throw new Error('Account created. Please confirm your email, then log in.');

    // The profiles row (including role) is created by the auth.users trigger.
    return data.user;
}

async function generateTeacherInvite(validHours = 168) {
    const { data, error } = await sb.rpc('generate_teacher_invite', { p_valid_hours: Number(validHours) });
    if (error) throw new Error(error.message || 'Could not generate a Teacher Invite Code.');
    return data;
}

async function listTeacherInvites() {
    const { data, error } = await sb.rpc('admin_teacher_invites');
    if (error) throw new Error(error.message || 'Could not load Teacher Invite Codes.');
    return data || [];
}

async function revokeTeacherInvite(inviteId) {
    const { data, error } = await sb.rpc('revoke_teacher_invite', { p_invite_id: inviteId });
    if (error) throw new Error(error.message || 'Could not revoke the Teacher Invite Code.');
    return data;
}

async function createTeacherAccount(profile) {
    assertProperProfileName(profile);
    const { data, error } = await sb.functions.invoke('create-teacher-account', {
        body: {
            fname: profile.fname,
            mname: profile.mname || '',
            lname: profile.lname,
            email: profile.email,
            bdate: profile.bdate || '',
            gender: profile.gender || profile.sex || '',
            sex: profile.gender || profile.sex || '',
            identityConfirmed: profile.identityConfirmed === true,
            validHours: Number(profile.validHours || 168)
        }
    });

    if (error) {
        let message = error.message || 'Could not create the teacher account.';
        const status = Number(error.context && error.context.status);
        if (error.context && typeof error.context.json === 'function') {
            try {
                const body = await error.context.json();
                if (body && (body.error || body.message)) message = body.error || body.message;
            } catch {}
        }

        if (status === 404) {
            message = "Teacher account service is not deployed yet. Deploy the 'create-teacher-account' Edge Function in Supabase, then try again.";
        } else if (status === 401 && /invalid jwt|non-2xx/i.test(message)) {
            message = 'Your admin session has expired. Sign out and sign in again, then retry.';
        } else if (error.name === 'FunctionsFetchError') {
            message = "Could not reach the teacher account service. Check your internet connection and confirm the 'create-teacher-account' Edge Function is deployed.";
        }

        throw new Error(message);
    }

    if (!data || !data.success || !data.temporaryPassword) {
        throw new Error(data?.error || 'The server did not return the teacher login details.');
    }
    return data;
}

/* ---------- teacher ratings ---------- */
/* submit_teacher_review() validates these five keys, so an overall star
   rating is stored with the same value repeated in each one. */
const TEACHER_RATING_SCORE_KEYS = ['content', 'creativity', 'execution', 'organization', 'impact'];

function teacherRatingValue(review) {
    if (!review || review.kind !== 'rubric') return 0;
    const scores = review.scores || {};
    const values = Object.values(scores)
        .map(Number)
        .filter(n => Number.isFinite(n) && n > 0);
    if (values.length) {
        const avg = values.reduce((a, b) => a + b, 0) / values.length;
        return Math.max(1, Math.min(5, Math.round(avg)));
    }
    if (review.totalScore != null && Number(review.totalScore) > 0) {
        return Math.max(1, Math.min(5, Math.round(Number(review.totalScore) / 5)));
    }
    return 0;
}

function teacherStarsHtml(value) {
    const v = Math.max(0, Math.min(5, Math.round(Number(value) || 0)));
    return `<span class="tr-stars" role="img" aria-label="${v} out of 5 stars">${[1, 2, 3, 4, 5]
        .map(n => `<i class="fa-solid fa-star${n <= v ? ' is-on' : ''}" aria-hidden="true"></i>`)
        .join('')}</span>`;
}

function mapTeacherReview(r) {
    return {
        id: r.id,
        teacherId: r.teacher_id,
        teacherName: r.teacher_name || 'Teacher',
        studentId: r.student_id,
        projectId: r.project_id,
        featuredSlot: r.featured_slot,
        kind: r.kind,
        message: r.message || '',
        scores: r.scores || null,
        totalScore: r.total_score == null ? null : Number(r.total_score),
        stage: r.stage || '',
        status: r.status || '',
        createdAt: r.created_at,
        updatedAt: r.updated_at
    };
}

async function submitTeacherReview(payload) {
    const { data, error } = await sb.rpc('submit_teacher_review', {
        p_kind: payload.kind,
        p_project_id: payload.projectId ?? null,
        p_featured_owner: payload.featuredOwnerId ?? null,
        p_featured_slot: payload.featuredSlot ?? null,
        p_message: payload.message || null,
        p_scores: payload.scores || null,
        p_stage: payload.stage || null,
        p_status: payload.status || null
    });
    if (error) throw new Error(error.message || 'Could not save this review.');
    return mapTeacherReview(data);
}

async function getProjectReviews(projectId) {
    const { data, error } = await sb.from('teacher_reviews')
        .select('*')
        .eq('project_id', projectId)
        .order('created_at', { ascending: false });
    if (error) throw new Error(error.message || 'Could not load teacher reviews.');
    return (data || []).map(mapTeacherReview);
}

async function getFeaturedReviews(slot, studentId = null) {
    let query = sb.from('teacher_reviews')
        .select('*')
        .eq('featured_slot', slot);
    if (studentId) query = query.eq('student_id', studentId);
    const { data, error } = await query.order('created_at', { ascending: false });
    if (error) throw new Error(error.message || 'Could not load teacher reviews.');
    return (data || []).map(mapTeacherReview);
}

function renderTeacherReviewsHtml(reviews) {
    const rows = (reviews || []).filter(r => r.kind === 'feedback' || r.kind === 'rubric');
    if (!rows.length) {
        return `<div class="tr-empty"><i class="fa-regular fa-star"></i> No teacher ratings yet.</div>`;
    }

    const ratings = rows.filter(r => r.kind === 'rubric' && teacherRatingValue(r) > 0);
    const feedback = rows.filter(r => r.kind === 'feedback' && r.message);

    const ratingsHtml = ratings.length ? `
        <section class="tr-section">
            <h5><i class="fa-solid fa-star"></i> Teacher Rating</h5>
            ${ratings.map(r => {
                const value = teacherRatingValue(r);
                return `
                <div class="tr-item">
                    <div class="tr-head">
                        <span class="tr-name">${esc(r.teacherName)}</span>
                        <span class="tr-total">${teacherStarsHtml(value)} <strong>${value}/5</strong></span>
                    </div>
                    ${r.message ? `<p class="tr-msg">${esc(r.message)}</p>` : ''}
                    <span class="tr-date">${esc(fmtDate(r.createdAt))}</span>
                </div>`;
            }).join('')}
        </section>` : '';

    const feedbackHtml = feedback.length ? `
        <section class="tr-section">
            <h5><i class="fa-solid fa-comment-dots"></i> Teacher Feedback</h5>
            ${feedback.map(r => `
                <div class="tr-item">
                    <div class="tr-head">
                        <span class="tr-name">${esc(r.teacherName)}</span>
                        <span class="tr-date">${esc(fmtDate(r.createdAt))}</span>
                    </div>
                    <p class="tr-msg">${esc(r.message)}</p>
                </div>`).join('')}
        </section>` : '';

    if (!ratingsHtml && !feedbackHtml) {
        return `<div class="tr-empty"><i class="fa-regular fa-star"></i> No teacher ratings yet.</div>`;
    }
    return ratingsHtml + feedbackHtml;
}

/* ---------- file storage ---------- */
async function uploadFile(file, uid, folder) {
    const safeName = file.name.replace(/[^\w.\-]+/g, '_');
    const path = `${uid}/${folder}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${safeName}`;
    const { error } = await sb.storage.from(BUCKET).upload(path, file, {
        contentType: file.type || 'application/octet-stream',
        upsert: false
    });
    if (error) throw new Error(error.message);
    const { data } = sb.storage.from(BUCKET).getPublicUrl(path);
    return { path, url: data.publicUrl };
}

async function removeFile(path) {
    if (!path) return;
    const { error } = await sb.storage.from(BUCKET).remove([path]);
    if (error) throw new Error(error.message || 'Could not remove the stored file.');
}

/* ---------- live web / app previews ---------- */
function extractLiveUrlFromTags(tags) {
    const hit = (tags || []).find(t => /^live:/i.test(String(t)));
    return hit ? safeUrl(String(hit).slice(5)) : '';
}

function isHtmlProject(item) {
    if (!item) return false;
    return String(item.mimeType || '').toLowerCase().includes('html')
        || /\.html?$/i.test(item.fileName || '')
        || /\.html?$/i.test(item.fileUrl || '');
}

function getLivePreviewUrl(item) {
    if (!item) return '';
    // Teams/SharePoint links need a Microsoft account, so they are never iframed.
    if (item.teamsUrl && (item.fileUrl === item.teamsUrl || item.liveUrl === item.teamsUrl)) return '';
    if (item.liveUrl) return item.liveUrl;
    if (item.category === 'link') return item.fileUrl || '';
    if (isHtmlProject(item)) return item.fileUrl || '';
    return '';
}

/* ---------- Microsoft Teams artifacts (link + optional imported copy) ---------- */
const CFSI_TEAMS_HOSTS = new Set([
    'teams.microsoft.com',
    'teams.live.com',
    'forms.office.com',
    '1drv.ms',
    'onedrive.live.com',
    'web.microsoftstream.com'
]);
const CFSI_TEAMS_HOST_SUFFIXES = ['.sharepoint.com', '.office.com', '.microsoftstream.com'];

function isMicrosoftArtifactHost(hostname) {
    const host = String(hostname || '').toLowerCase();
    if (!host) return false;
    return CFSI_TEAMS_HOSTS.has(host)
        || CFSI_TEAMS_HOST_SUFFIXES.some(suffix => host.endsWith(suffix));
}

function normalizeTeamsUrl(raw) {
    let value = String(raw || '').trim();
    if (!value) return '';
    if (!/^https?:\/\//i.test(value)) value = 'https://' + value;
    try {
        const u = new URL(value);
        if (u.protocol !== 'https:') return '';
        if (u.username || u.password) return '';
        if (!isMicrosoftArtifactHost(u.hostname)) return '';
        return u.href;
    } catch {
        return '';
    }
}

function extractTeamsUrlFromTags(tags) {
    const hit = (tags || []).find(t => /^teams:/i.test(String(t)));
    return hit ? normalizeTeamsUrl(String(hit).slice(6)) : '';
}

function teamsArtifactKind(url) {
    let u;
    try { u = new URL(url); } catch { return 'teams'; }
    const host = u.hostname.toLowerCase();
    const path = (u.pathname + u.search).toLowerCase();

    if (host === 'forms.office.com' || /\/forms?\//i.test(path)) return 'form';
    if (/onenote|\.one(\?|#|$)/i.test(path) || /\/:[a-z]*o[a-z]*:/i.test(path)) return 'notebook';
    if (host === 'web.microsoftstream.com' || /recording|stream\.aspx/i.test(path)) return 'recording';
    if (/\/l\/assignment|\/l\/class/i.test(path)) return 'assignment';
    if (/\/l\/meet|\/l\/call/i.test(path)) return 'meeting';
    if (/\/l\/(channel|chat|message|conversation|team)\b/i.test(path)) return 'chat';
    if (host === '1drv.ms' || host === 'onedrive.live.com'
        || host.endsWith('.sharepoint.com') || host.endsWith('.office.com')
        || /\/:[a-z]+\//i.test(path)) return 'file';
    return 'teams';
}

function teamsKindMeta(kind) {
    const map = {
        file: { label: 'Microsoft 365 file', icon: 'fa-file-lines' },
        recording: { label: 'Meeting recording', icon: 'fa-circle-play' },
        notebook: { label: 'OneNote notebook', icon: 'fa-book-open' },
        form: { label: 'Microsoft Form', icon: 'fa-square-poll-vertical' },
        chat: { label: 'Teams conversation', icon: 'fa-comments' },
        assignment: { label: 'Teams assignment', icon: 'fa-clipboard-list' },
        meeting: { label: 'Teams meeting', icon: 'fa-video' },
        teams: { label: 'Microsoft Teams artifact', icon: 'fa-people-group' }
    };
    return map[kind] || map.teams;
}

function teamsActionLabel(url) {
    let host = '';
    try { host = new URL(url).hostname.toLowerCase(); } catch { return 'Open in Microsoft Teams'; }
    if (host === 'forms.office.com') return 'Open Microsoft Form';
    if (host.endsWith('.sharepoint.com') || host.endsWith('.office.com')
        || host === '1drv.ms' || host === 'onedrive.live.com') return 'Open in Microsoft 365';
    return 'Open in Microsoft Teams';
}

/* ---------- skill tags ---------- */
const SKILL_ALIASES = {
    'js': 'JavaScript',
    'javascript': 'JavaScript',
    'java script': 'JavaScript',
    'ecmascript': 'JavaScript',
    'py': 'Python',
    'python': 'Python',
    'html': 'HTML/CSS',
    'css': 'HTML/CSS',
    'html/css': 'HTML/CSS',
    'html-css': 'HTML/CSS',
    'html css': 'HTML/CSS',
    'html5': 'HTML/CSS',
    'css3': 'HTML/CSS',
    'react': 'React',
    'reactjs': 'React',
    'react.js': 'React',
    'ui': 'UI Design',
    'ui design': 'UI Design',
    'ui/ux': 'UI Design',
    'ux': 'UI Design',
    'ux design': 'UI Design',
    'figma': 'Figma',
    'graphic design': 'Graphic Design',
    'video editing': 'Video Editing',
    'photography': 'Photography',
    'data analysis': 'Data Analysis',
    'data analytics': 'Data Analysis',
    'excel': 'Excel',
    'ms excel': 'Excel',
    'microsoft excel': 'Excel',
    'robotics': 'Robotics',
    'arduino': 'Arduino',
    '3d modeling': '3D Modeling',
    '3d modelling': '3D Modeling',
    '3d model': '3D Modeling',
    'research writing': 'Research Writing',
    'research-writing': 'Research Writing',
    'public speaking': 'Public Speaking',
    'canva': 'Canva'
};

function canonicalSkillName(value) {
    const text = String(value || '').trim().replace(/\s+/g, ' ');
    const key = text.toLowerCase()
        .replace(/\s*\/\s*/g, '/')
        .replace(/\s*-\s*/g, '-');
    return SKILL_ALIASES[key] || text;
}

function parseSkillInput(raw) {
    const out = [];
    String(raw || '')
        .split(/[,;]+/)
        .map(v => v.trim().replace(/^#/, '').replace(/^skill:/i, '').replace(/\s+/g, ' '))
        .map(canonicalSkillName)
        .forEach(v => {
            if (v && v.length <= 32 && !out.some(x => x.toLowerCase() === v.toLowerCase())) {
                out.push(v);
            }
        });
    return out.slice(0, 10);
}

function dedupeTags(tags) {
    const out = [];
    (tags || []).forEach(tag => {
        const text = String(tag ?? '').trim();
        if (text && !out.some(x => x.toLowerCase() === text.toLowerCase())) out.push(text);
    });
    return out;
}

function parseTagInput(raw) {
    const source = Array.isArray(raw) ? raw.join(',') : String(raw || '');
    return dedupeTags(source
        .split(',')
        .map(t => t.trim())
        .filter(Boolean)
        .map(t => '#' + t.replace(/^#+/, '').trim().replace(/\s+/g, ' '))
        .filter(t => t.length > 1));
}

function normalizeSkillList(raw) {
    if (Array.isArray(raw)) return parseSkillInput(raw.join(','));
    return parseSkillInput(raw);
}

function extractSkillsFromTags(tags) {
    const hits = (tags || [])
        .filter(t => /^skill:/i.test(String(t)))
        .map(t => String(t).slice(6));
    return normalizeSkillList(hits);
}

function mergeSkills(a, b) {
    const out = [];
    [...(a || []), ...(b || [])].forEach(v => {
        const s = String(v || '').trim();
        if (s && !out.some(x => x.toLowerCase() === s.toLowerCase())) out.push(s);
    });
    return out.slice(0, 10);
}

/* ---------- map a DB row to the object the pages use ---------- */
function mapProject(r) {
    const rawTags = r.tags || [];
    const teamsUrl = safeUrl(r.teams_url || '') || extractTeamsUrlFromTags(rawTags);
    return {
        id: r.id,
        authorId: r.user_id,
        author: r.author || 'CFSI Student',
        title: r.title,
        groupTitle: r.group_title,
        fileName: r.file_name,
        category: r.category,
        subject: inferSubjectFromProject(r),
        term: inferTermFromProject(r),
        size: Number(r.size_mb) || 0,
        desc: r.description || '',
        tags: dedupeTags(rawTags.filter(t => !/^live:/i.test(String(t)) && !/^skill:/i.test(String(t)) && !/^reflect:/i.test(String(t)) && !/^teams:/i.test(String(t)))),
        skills: mergeSkills(normalizeSkillList(r.skills), extractSkillsFromTags(rawTags)),
        reflection: parseProjectReflection(r),
        date: fmtDate(r.created_at),
        timestamp: new Date(r.created_at).getTime(),
        fileUrl: safeUrl(r.file_url),
        liveUrl: safeUrl(r.live_url || '') || extractLiveUrlFromTags(rawTags),
        teamsUrl,
        teamsKind: teamsUrl ? teamsArtifactKind(teamsUrl) : '',
        storagePath: r.storage_path,
        mimeType: r.mime_type || '',
        isPublic: r.is_public,
        safetyOverride: r.safety_override === true,
        visibility: ['private', 'teacher', 'parents', 'public'].includes(r.visibility)
            ? r.visibility
            : (r.is_public ? 'public' : 'private'),
        shareToken: r.share_token || '',
        shareEnabled: r.share_enabled === true,
        batchId: r.batch_id
    };
}

function initPasswordToggles() {
    document.querySelectorAll('[data-password-toggle]').forEach(button => {
        const input = document.getElementById(button.dataset.passwordToggle);
        if (!input) return;

        button.addEventListener('click', () => {
            const reveal = input.type === 'password';
            const selectionStart = input.selectionStart;
            const selectionEnd = input.selectionEnd;

            input.type = reveal ? 'text' : 'password';
            button.setAttribute('aria-pressed', String(reveal));
            button.setAttribute('aria-label', reveal ? 'Hide password' : 'Show password');
            button.title = reveal ? 'Hide password' : 'Show password';
            button.querySelector('i').className = reveal ? 'fa-solid fa-eye-slash' : 'fa-solid fa-eye';

            input.focus({ preventScroll: true });
            try {
                input.setSelectionRange(selectionStart, selectionEnd);
            } catch {}
        });
    });
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initPasswordToggles, { once: true });
} else {
    initPasswordToggles();
}

/* =====================================================
   GLOBAL PROMISE ERROR HANDLER
   ===================================================== */

window.addEventListener('unhandledrejection', event => {
    console.error('Unhandled Promise Rejection:', event.reason);

    const message =
        event.reason?.message ||
        'An unexpected error occurred.';

    try {
        if (typeof showToast === 'function') {
            showToast(message);
        }
    } catch (_) {}

    event.preventDefault();
});

/* =====================================================
   GLOBAL UNHANDLED PROMISE DETECTION
   ===================================================== */

window.addEventListener('unhandledrejection', event => {
    console.error(
        'Unhandled Promise Rejection:',
        event.reason
    );

    event.preventDefault();
});