// Shared helpers for the online lobby and online game pages.
// Loaded as a plain script before each page script (no ES modules).
const OnlineShared = {
    async apiFetch(path, options = {}) {
        const response = await fetch(`/api${path}`, {
            headers: {
                'Content-Type': 'application/json',
                ...(options.headers || {})
            },
            ...options
        });

        const text = await response.text();
        let payload = null;
        if (text) {
            try {
                payload = JSON.parse(text);
            } catch {
                payload = { message: text };
            }
        }

        if (!response.ok) {
            const error = new Error(payload?.error || payload?.message || 'Request failed');
            error.status = response.status;
            throw error;
        }

        return payload;
    },

    // Invite links point at the lobby page, since that is where ?join= is consumed.
    getInviteLink(code) {
        const lobbyPath = window.location.pathname.replace(/[^/]+$/, 'online-multiplayer.html');
        return `${window.location.origin}${lobbyPath}?join=${encodeURIComponent(code)}`;
    },

    setInviteLinkStatus(message, error = false) {
        const statusElement = document.getElementById('invite-link-status');
        if (!statusElement) {
            return;
        }
        statusElement.textContent = message;
        statusElement.classList.toggle('error', error);
    }
};