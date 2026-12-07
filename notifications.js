/* ===== Notification bell dropdown (shared across student pages) =====
   Self-contained: it resolves the current user, loads their notifications
   from Supabase, and renders them inside the header bell dropdown.
   Requires auth.js (for `sb`, `esc`, `normalizeStrand`, `getUser`). */
(function () {
    'use strict';

    let currentUser = null;
    let notificationItems = [];

    function panelEl() {
        return document.getElementById('notificationPanel');
    }

    function formatNotifTime(value) {
        const d = new Date(value);
        if (Number.isNaN(d.getTime())) return '';
        return d.toLocaleString([], {
            month: 'short', day: 'numeric', year: 'numeric',
            hour: 'numeric', minute: '2-digit'
        });
    }

    function notifActionText(n) {
        const actor = n.actor_name || (n.actor_id ? 'A student' : 'Guest visitor');
        const name = `<strong>${esc(actor)}</strong>`;
        if (n.type === 'project_view') return `${name} viewed your project`;
        if (n.type === 'featured_rating') return `${name} rated your featured project`;
        return `${name} rated your portfolio`;
    }

    function renderNotifications() {
        const container = document.getElementById('notificationContainer');
        const markAllBtn = document.getElementById('markAllNotifReadBtn');
        if (!container) return;

        const unread = notificationItems.filter(n => !n.is_read).length;
        const badge = document.getElementById('notifBellBadge');
        if (badge) {
            badge.textContent = unread > 99 ? '99+' : String(unread);
            badge.style.display = unread ? 'inline-flex' : 'none';
        }
        if (markAllBtn) markAllBtn.disabled = unread === 0;

        if (!notificationItems.length) {
            container.innerHTML = `
                <div class="no-activity-msg notification-empty">
                    <i class="fa-regular fa-bell"></i>
                    <div>No notifications yet.</div>
                    <span>Ratings and views of your projects will appear here.</span>
                </div>`;
            return;
        }

        container.innerHTML = notificationItems.map(n => {
            const score = (n.type !== 'project_view' && n.score != null)
                ? `<span class="notif-score"><i class="fa-solid fa-star"></i> ${esc(n.score)}/5</span>`
                : '';
            const target = n.project_title
                ? ` &ldquo;${esc(n.project_title)}&rdquo;`
                : (n.type === 'featured_rating' && n.featured_slot != null
                    ? ` (slot ${esc(n.featured_slot)})`
                    : '');
            const meta = [normalizeStrand(n.actor_strand), n.actor_grade, n.actor_section]
                .filter(Boolean).join(' &bull; ');
            const actorLine = meta || (n.actor_id ? 'Student' : 'Not signed in');
            const icon = n.type === 'project_view'
                ? 'fa-eye'
                : (n.type === 'featured_rating' ? 'fa-star' : 'fa-ranking-star');
            const typeClass = n.type === 'project_view'
                ? 'project_view'
                : (n.type === 'featured_rating' ? 'featured_rating' : 'portfolio_rating');
            const href = n.project_id
                ? `Community.html?project=${encodeURIComponent(n.project_id)}`
                : ((n.type === 'portfolio_rating' || n.type === 'featured_rating')
                    ? `Community.html?student=${encodeURIComponent(currentUser.id)}`
                    : '');

            const tag = href ? 'a' : 'div';
            const linkAttrs = href ? `href="${href}" target="_blank" rel="noopener"` : '';

            return `
                <${tag} class="notification-item ${n.is_read ? '' : 'unread'}" data-notif-id="${esc(String(n.id))}" ${linkAttrs}>
                    <div class="notification-icon ${typeClass}"><i class="fa-solid ${icon}"></i></div>
                    <div class="notification-content">
                        <div class="notification-text">${notifActionText(n)}${target} ${score}</div>
                        <div class="notification-actor"><i class="fa-solid fa-id-badge"></i> ${actorLine}</div>
                        <div class="notification-time"><i class="fa-regular fa-clock"></i> ${esc(formatNotifTime(n.created_at))}</div>
                    </div>
                </${tag}>`;
        }).join('');

        container.querySelectorAll('.notification-item').forEach(item => {
            item.addEventListener('click', async () => {
                try {
                    await markNotificationRead(item.dataset.notifId);
                } catch (error) {
                    alert('Could not mark that notification as read. Please try again.');
                }
            });
        });
    }

    async function loadNotifications() {
        const container = document.getElementById('notificationContainer');
        if (!container || !currentUser) return;

        const { data, error } = await sb.from('notifications')
            .select('*')
            .eq('user_id', currentUser.id)
            .order('created_at', { ascending: false })
            .limit(40);

        if (error) {
            container.innerHTML = `
                <div class="no-activity-msg notification-empty">
                    <i class="fa-regular fa-bell"></i>
                    <div>Could not load notifications.</div>
                    <span>If this is your first time, run notifications.sql in Supabase.</span>
                </div>`;
            return;
        }

        notificationItems = data || [];
        renderNotifications();
    }

    function loadNotificationsSafely() {
        loadNotifications().catch(error => {
            console.error('Could not load notifications:', error);
            const container = document.getElementById('notificationContainer');
            if (container) container.innerHTML = '<div class="no-activity-msg notification-empty">Could not load notifications.</div>';
        });
    }

    async function markNotificationRead(id) {
        const item = notificationItems.find(n => String(n.id) === String(id));
        if (!item || item.is_read) return;

        const { error } = await sb.from('notifications')
            .update({ is_read: true })
            .eq('id', item.id)
            .eq('user_id', currentUser.id);
        if (error) throw error;

        item.is_read = true;
        renderNotifications();
    }

    async function markAllNotificationsRead() {
        if (!notificationItems.some(n => !n.is_read)) return;

        try {
            const { error } = await sb.from('notifications')
                .update({ is_read: true })
                .eq('user_id', currentUser.id)
                .eq('is_read', false);
            if (error) throw error;

            notificationItems.forEach(n => { n.is_read = true; });
            renderNotifications();
        } catch (error) {
            console.warn('Could not mark all notifications as read:', error);
            alert('Could not mark all notifications as read. Please try again.');
        }
    }

    function toggleNotifications(event) {
        if (event) event.preventDefault();
        const panel = panelEl();
        if (!panel) return;
        const willOpen = !panel.classList.contains('open');
        panel.classList.toggle('open', willOpen);
        if (willOpen) loadNotificationsSafely();
    }

    function closeNotifications() {
        const panel = panelEl();
        if (panel) panel.classList.remove('open');
    }

    // Expose for inline onclick handlers / other scripts.
    window.toggleNotifications = toggleNotifications;
    window.closeNotifications = closeNotifications;

    document.addEventListener('click', (event) => {
        const panel = panelEl();
        if (!panel || !panel.classList.contains('open')) return;
        if (event.target.closest('.nav-notif-btn') || event.target.closest('.notif-panel')) return;
        panel.classList.remove('open');
    });

    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') closeNotifications();
    });

    window.addEventListener('focus', () => {
        if (currentUser) loadNotificationsSafely();
    });

    window.addEventListener('DOMContentLoaded', async () => {
        if (!panelEl()) return;

        document.getElementById('markAllNotifReadBtn')
            ?.addEventListener('click', markAllNotificationsRead);

        try {
            const user = await getUser();
            if (!user) return;
            currentUser = user;
        } catch (error) {
            console.error('Could not resolve user for notifications:', error);
            return;
        }

        loadNotificationsSafely();

        if (window.location.hash === '#notifications') {
            setTimeout(() => {
                const panel = panelEl();
                if (panel) panel.classList.add('open');
            }, 80);
        }

        setInterval(() => {
            if (currentUser && !document.hidden) loadNotificationsSafely();
        }, 60000);
    });
})();
