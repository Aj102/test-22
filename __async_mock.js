/* Temporary async verification mock. */
(function () {
    const role = sessionStorage.getItem('__async_role') || 'student';
    const fail = JSON.parse(sessionStorage.getItem('__async_fail') || '[]');
    const delay = Number(sessionStorage.getItem('__async_delay') || 0);
    const calls = [];
    const ids = {
        student: '11111111-1111-4111-8111-111111111111',
        teacher: '22222222-2222-4222-8222-222222222222',
        parent: '33333333-3333-4333-8333-333333333333',
        admin: '44444444-4444-4444-8444-444444444444'
    };
    const emails = {
        student: 'student@cfsieducation.com',
        teacher: 'teacher@cfsieducation.com',
        parent: 'parent@example.com',
        admin: 'admin@cfsieducation.com'
    };
    const user = {
        id: ids[role] || ids.student,
        email: emails[role] || emails.student,
        user_metadata: { role, fname: 'Test', mname: 'Reyes', lname: role[0].toUpperCase() + role.slice(1) }
    };
    const profiles = Object.keys(ids).map(key => ({
        id: ids[key],
        role: key,
        fname: 'Test',
        mname: 'Reyes',
        lname: key[0].toUpperCase() + key.slice(1),
        email: emails[key],
        grade: key === 'student' ? '12' : '',
        strand: key === 'student' ? 'ICT' : '',
        section: key === 'student' ? 'A' : '',
        avatar_url: '',
        avatar_path: '',
        bio: 'Mock profile',
        must_change_password: false
    }));
    const now = new Date().toISOString();
    const tables = {
        profiles,
        projects: [
            {
                id: 901, user_id: ids.student, author: 'Test Student', title: 'Mock project',
                file_name: 'mock.png', category: 'image', subject: 'Coding & ICT', term: 'Term 1',
                description: 'Mock project description', tags: ['#CodingICT'], skills: ['JavaScript'],
                file_url: 'https://example.com/mock.png', live_url: '', mime_type: 'image/png',
                size_mb: 1, is_public: true, visibility: 'public', created_at: now
            }
        ],
        ratings: [],
        featured_ratings: [],
        featured: [
            { user_id: ids.student, slot: 1, image_url: 'https://example.com/featured.png', caption: 'Mock featured', created_at: now }
        ],
        public_profiles: [{ id: ids.student, fname: 'Test', lname: 'Student', avatar_url: '' }],
        teacher_reviews: [],
        notifications: [{ id: 1, user_id: ids.student, is_read: false, type: 'project_view', created_at: now }],
        activities: [],
        exhibitions: [],
        exhibition_items: [],
        project_views: []
    };

    window.__asyncState = { role, fail, calls, tables, user };

    function wait() {
        return delay ? new Promise(resolve => setTimeout(resolve, delay)) : Promise.resolve();
    }

    function failureFor(key) {
        if (fail.includes('reject:' + key)) return { reject: true, message: 'Network failure: ' + key };
        if (fail.includes(key)) return { reject: false, message: 'Mock failure: ' + key };
        return null;
    }

    function resultFor(key, data) {
        return wait().then(() => {
            calls.push({ key, data });
            const failure = failureFor(key);
            if (failure) {
                if (failure.reject) throw new Error(failure.message);
                return { data: null, error: { message: failure.message } };
            }
            return { data, error: null };
        });
    }

    function matches(row, filters) {
        return filters.every(filter => {
            if (filter.type === 'eq') return String(row[filter.column] ?? '') === String(filter.value ?? '');
            if (filter.type === 'neq') return String(row[filter.column] ?? '') !== String(filter.value ?? '');
            if (filter.type === 'in') return filter.value.map(String).includes(String(row[filter.column] ?? ''));
            if (filter.type === 'is') return filter.value === null ? row[filter.column] == null : row[filter.column] === filter.value;
            if (filter.type === 'not') return filter.value === null ? row[filter.column] != null : row[filter.column] !== filter.value;
            return true;
        });
    }

    function makeQuery(table) {
        const filters = [];
        let operation = 'select';
        let payload = null;
        const q = {};
        ['select', 'eq', 'neq', 'order', 'limit', 'or', 'is', 'not', 'match', 'in', 'range', 'filter'].forEach(method => {
            q[method] = (...args) => {
                if (method === 'eq' || method === 'neq' || method === 'is' || method === 'not') {
                    filters.push({ type: method, column: args[0], value: args[1] });
                } else if (method === 'in') {
                    filters.push({ type: 'in', column: args[0], value: args[1] || [] });
                }
                return q;
            };
        });
        q.insert = rows => { operation = 'insert'; payload = rows; return q; };
        q.upsert = rows => { operation = 'upsert'; payload = rows; return q; };
        q.update = rows => { operation = 'update'; payload = rows; return q; };
        q.delete = () => { operation = 'delete'; payload = null; return q; };
        q.maybeSingle = () => execute(true);
        q.single = () => execute(true);
        q.then = (resolve, reject) => execute(false).then(resolve, reject);

        function execute(single) {
            const key = table + ':' + operation;
            return wait().then(() => {
                calls.push({ key, payload, filters: filters.slice() });
                const failure = failureFor(key);
                if (failure) {
                    if (failure.reject) throw new Error(failure.message);
                    return { data: null, error: { message: failure.message } };
                }
                const rows = tables[table] || (tables[table] = []);
                if (operation === 'insert' || operation === 'upsert') {
                    const incoming = Array.isArray(payload) ? payload : [payload];
                    incoming.forEach(item => {
                        const existing = operation === 'upsert'
                            ? rows.find(row => Object.keys(item).every(column => String(row[column] ?? '') === String(item[column] ?? '')))
                            : null;
                        if (existing) Object.assign(existing, item);
                        else rows.push({ id: rows.length + 1, ...item });
                    });
                    return { data: payload, error: null };
                }
                if (operation === 'update') {
                    rows.filter(row => matches(row, filters)).forEach(row => Object.assign(row, payload));
                    return { data: payload, error: null };
                }
                if (operation === 'delete') {
                    tables[table] = rows.filter(row => !matches(row, filters));
                    return { data: null, error: null };
                }
                let selected = rows.filter(row => matches(row, filters));
                if (single) return { data: selected[0] || null, error: null };
                return { data: selected, error: null };
            });
        }
        return q;
    }

    function rpc(name, params) {
        const key = 'rpc:' + name;
        return wait().then(() => {
            calls.push({ key, params });
            const failure = failureFor(key);
            if (failure) {
                if (failure.reject) throw new Error(failure.message);
                return { data: null, error: { message: failure.message } };
            }
            if (name === 'community_directory' || name === 'student_name_directory') {
                return { data: [{ id: ids.student, fname: 'Test', mname: 'Ryes', lname: 'Student', grade: '12', strand: 'ICT', section: 'A' }], error: null };
            }
            if (name === 'my_children') {
                return { data: [{ link_id: 1, student_id: ids.student, status: 'approved', fname: 'Test', lname: 'Student', grade: '12', strand: 'ICT', section: 'A', avatar_url: '', bio: 'Mock child' }], error: null };
            }
            if (name === 'my_parent_links') return { data: [], error: null };
            if (name === 'ensure_parent_link_code') return { data: 'PARNENT-ABCD', error: null };
            if (name === 'request_parent_link' || name === 'respond_parent_link' || name === 'revoke_parent_link') return { data: { success: true }, error: null };
            if (name === 'get_shared_project') return { data: [{ ...tables.projects[0], id: 901 }], error: null };
            if (name === 'set_project_share') return { data: [{ share_token: 'a'.repeat(32), share_enabled: !!params?.p_enabled }], error: null };
            if (name === 'student_registration_status') return { data: { open: true, updated_at: now }, error: null };
            if (name === 'submit_teacher_review') {
                const row = {
                    id: tables.teacher_reviews.length + 1,
                    teacher_id: user.id,
                    student_id: params?.p_project_id != null ? ids.student : params?.p_featured_owner,
                    project_id: params?.p_project_id ?? null,
                    featured_slot: params?.p_featured_slot ?? null,
                    kind: params?.p_kind,
                    message: params?.p_message || null,
                    scores: params?.p_scores || null,
                    total_score: params?.p_scores ? Object.values(params.p_scores).reduce((a, b) => a + Number(b || 0), 0) : null,
                    teacher_name: 'Test Teacher',
                    created_at: now,
                    updated_at: now
                };
                tables.teacher_reviews.push(row);
                return { data: row, error: null };
            }
            return { data: null, error: null };
        });
    }

    const mockClient = {
        auth: {
            getSession: () => resultFor('auth:getSession', { session: { user } }),
            getUser: () => resultFor('auth:getUser', { user }),
            onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
            updateUser: ({ data }) => resultFor('auth:updateUser', { user: Object.assign(user, { user_metadata: Object.assign(user.user_metadata, data || {}) }) }),
            signOut: () => resultFor('auth:signOut', null),
            signInWithPassword: ({ email, password }) => resultFor('auth:signInWithPassword', password === 'wrong-password' ? null : { user, session: { user } }),
            signUp: () => resultFor('auth:signUp', { user, session: { user } })
        },
        from: makeQuery,
        rpc,
        functions: {
            invoke: () => resultFor('functions:moderate-upload', { flagged: false, reasons: [], checks: { video: 'ok' } })
        },
        storage: {
            from() {
                return {
                    upload: (path) => resultFor('storage:upload', { path }),
                    remove: (paths) => resultFor('storage:remove', paths),
                    getPublicUrl: (path) => ({ data: { publicUrl: 'https://example.com/' + path } })
                };
            }
        },
        channel() { return { on() { return this; }, subscribe() { return this; } }; },
        removeChannel() {}
    };

    window.supabase = { createClient: () => mockClient };
})();
