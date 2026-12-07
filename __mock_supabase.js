/* Mock Supabase client for Microsoft Teams integration tests. */
(function () {
    const page = String(window.location.pathname || '');
    const isCommunity = page.includes('__mock_community');
    const isTeacher = page.includes('__mock_teacher');

    const mockUser = {
        id: isTeacher
            ? '22222222-2222-4222-8222-222222222222'
            : '11111111-1111-4111-8111-111111111111',
        email: isTeacher ? 'teacher.personal@gmail.com' : 'student@cfsieducation.com',
        user_metadata: isTeacher
            ? { role: 'teacher', fname: 'Test', mname: 'Cruz', lname: 'Teacher', strand: 'HUMSS' }
            : { role: 'student', fname: 'Test', mname: 'Reyes', lname: 'Student' }
    };
    const profile = isTeacher
        ? {
            id: mockUser.id, role: 'teacher', fname: 'Test', lname: 'Teacher',
            grade: '', strand: 'HUMMS', section: '', email: mockUser.email
        }
        : {
            id: mockUser.id, role: 'student', fname: 'Test', lname: 'Student',
            grade: '12', strand: 'ICT', section: 'A', email: mockUser.email
        };

    const studentId = '11111111-1111-4111-8111-111111111111';
    const authorId = isTeacher ? studentId : mockUser.id;
    const hasShowcase = isCommunity || page.includes('__mock_index') || isTeacher;

    const teamsLink = 'https://teams.microsoft.com/l/meetingrecording/meeting-abc-123?tenantId=school';
    const teamsFile = 'https://cfsi.sharepoint.com/:w:/r/sites/Capstone/Shared%20Documents/Final%20Paper.docx';

    const sampleProjects = [
        {
            id: 901, user_id: authorId, author: 'Test Student',
            title: 'Capstone defense recording', group_title: 'Capstone defense recording',
            file_name: teamsLink, category: 'link', subject: 'Research & Capstone',
            term: 'SY 2026–2027 • Term 2', size_mb: 0,
            description: 'Recorded walkthrough of our capstone prototype, kept in Teams.',
            tags: ['#ResearchCapstone', '#MicrosoftTeams', 'teams:' + teamsLink],
            skills: ['Research Writing'], file_url: teamsLink, live_url: null,
            mime_type: 'text/uri-list', is_public: true, visibility: 'public',
            created_at: '2026-11-10T08:00:00Z'
        },
        {
            id: 902, user_id: authorId, author: 'Test Student',
            title: 'Final paper (imported copy)', group_title: 'Final paper (imported copy)',
            file_name: 'Final Paper.docx', category: 'document', subject: 'Research & Capstone',
            term: 'SY 2026–2027 • Term 2', size_mb: 1.5,
            description: 'Downloaded from Teams and attached for permanent storage.',
            tags: ['#ResearchCapstone', '#MicrosoftTeams', 'teams:' + teamsFile],
            skills: ['Research Writing'],
            file_url: 'https://tgwmeyxtgdlljyrqfopb.supabase.co/storage/v1/object/public/uploads/mock/final.docx',
            live_url: null,
            mime_type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            is_public: true, visibility: 'public', created_at: '2026-11-09T08:00:00Z'
        }
    ];

    const sharedRow = {
        title: 'Capstone defense recording', author: 'Test Student',
        category: 'link', subject: 'Research & Capstone', term: 'SY 2026–2027 • Term 2',
        description: 'Recorded walkthrough of our capstone prototype, kept in Teams.',
        tags: ['#ResearchCapstone', '#MicrosoftTeams', 'teams:' + teamsLink],
        skills: ['Research Writing'], reflection: null,
        file_url: teamsLink, file_name: teamsLink, live_url: null, size_mb: 0,
        created_at: '2026-11-10T08:00:00Z', is_public: true, visibility: 'public'
    };

    const featuredRows = [
        { user_id: authorId, slot: 1, image_url: 'https://picsum.photos/seed/f1/640/420', caption: 'Capstone poster' },
        { user_id: authorId, slot: 2, image_url: 'https://picsum.photos/seed/f2/640/420', caption: '' }
    ];

    const tables = {
        profiles: [profile],
        projects: hasShowcase ? sampleProjects : [],
        ratings: [],
        exhibitions: [],
        exhibition_items: [],
        teacher_reviews: [],
        featured_ratings: [],
        featured: hasShowcase ? featuredRows : [],
        public_profiles: hasShowcase
            ? [{ id: authorId, fname: 'Test', lname: 'Student', avatar_url: null }]
            : []
    };
    const captured = { inserts: [] };
    window.__captured = captured;

    function rowsFor(table) { return (tables[table] || []).slice(); }

    function rpcFor(name, params) {
        if (name === 'community_directory') {
            return { data: [{ id: mockUser.id, fname: 'Test', lname: 'Student', grade: '12', strand: 'ICT' }], error: null };
        }
        if (name === 'student_name_directory') {
            return { data: [{ id: studentId, fname: 'Test', mname: 'Reyes', lname: 'Student', grade: '12', strand: 'ICT', section: 'Gosling' }], error: null };
        }
        if (name === 'get_shared_project') return { data: [sharedRow], error: null };
        if (name === 'set_project_share') return { data: [{ share_token: 'a'.repeat(32), share_enabled: true }], error: null };
        if (name === 'submit_teacher_review') {
            const p = params || {};
            const scores = p.p_scores || null;
            const total = scores
                ? Object.values(scores).reduce((sum, value) => sum + Number(value || 0), 0)
                : null;
            const match = tables.teacher_reviews.find(row =>
                row.teacher_id === mockUser.id
                && row.kind === p.p_kind
                && (p.p_project_id != null
                    ? row.project_id === p.p_project_id
                    : row.featured_slot === p.p_featured_slot && row.student_id === p.p_featured_owner)
            );
            const row = {
                id: match ? match.id : tables.teacher_reviews.length + 1,
                teacher_id: mockUser.id,
                student_id: p.p_project_id != null ? authorId : p.p_featured_owner,
                project_id: p.p_project_id ?? null,
                featured_slot: p.p_featured_slot ?? null,
                kind: p.p_kind,
                message: p.p_message || null,
                scores,
                total_score: total,
                stage: p.p_stage || null,
                status: p.p_status || null,
                teacher_name: 'Test Teacher',
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString()
            };
            if (match) Object.assign(match, row);
            else tables.teacher_reviews.push(row);
            return { data: row, error: null };
        }
        return { data: null, error: null };
    }

    function makeQuery(table) {
        const q = {};
        ['select', 'eq', 'neq', 'order', 'limit', 'or', 'is', 'not', 'match', 'in', 'range', 'filter']
            .forEach(m => { q[m] = () => q; });
        q.insert = rows => {
            captured.inserts.push({ table, rows });
            (tables[table] = tables[table] || []).push(...(Array.isArray(rows) ? rows : [rows]));
            return q;
        };
        q.upsert = q.insert;
        q.update = rows => {
            captured.updates = captured.updates || [];
            captured.updates.push({ table, rows });
            return q;
        };
        q.delete = () => q;
        q.single = () => Promise.resolve({ data: rowsFor(table)[0] || null, error: null });
        q.maybeSingle = () => Promise.resolve(table === 'profiles'
            ? { data: profile, error: null }
            : { data: null, error: null });
        q.then = (res, rej) => Promise.resolve({ data: rowsFor(table), error: null }).then(res, rej);
        return q;
    }

    const mockClient = {
        auth: {
            getSession: async () => ({ data: { session: { user: mockUser } }, error: null }),
            getUser: async () => ({ data: { user: mockUser }, error: null }),
            onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
            updateUser: async ({ data }) => {
                Object.assign(mockUser.user_metadata, data || {});
                return { data: { user: mockUser }, error: null };
            },
            signInWithPassword: async ({ email, password }) => {
                const ok = String(email || '').trim().toLowerCase() === mockUser.email
                    && password !== 'wrong-password';
                if (!ok) {
                    return { data: { user: null, session: null }, error: { message: 'Invalid login credentials' } };
                }
                return { data: { user: mockUser, session: { user: mockUser } }, error: null };
            },
            signOut: async () => ({ error: null })
        },
        from(table) { return makeQuery(table); },
        rpc(name, params) { return Promise.resolve(rpcFor(name, params)); },
        functions: {
            invoke: async () => ({ data: { flagged: false, reasons: [], checks: {} }, error: null })
        },
        storage: {
            from() {
                return {
                    upload: async () => ({ data: { path: 'mock/imported-file.png' }, error: null }),
                    remove: async () => ({ data: null, error: null }),
                    getPublicUrl: () => ({
                        data: { publicUrl: 'https://tgwmeyxtgdlljyrqfopb.supabase.co/storage/v1/object/public/uploads/mock/imported-file.png' }
                    })
                };
            }
        },
        channel() {
            return { on() { return this; }, subscribe() { return this; } };
        },
        removeChannel() {}
    };

    window.supabase = { createClient: () => mockClient };
})();
