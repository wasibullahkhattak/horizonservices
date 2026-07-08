// Supabase Configuration - Direct Browser Connection
// This file is included in every HTML page

const SUPABASE_URL = 'https://bgyeampvucakfstlodsz.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_IpOmQgH9fFOHTv08wLRM8A_lyi7TzPH';

// We'll use the REST API directly since we can't use ES modules in all pages
const supabaseRestUrl = SUPABASE_URL + '/rest/v1';
const supabaseHeaders = {
    'apikey': SUPABASE_ANON_KEY,
    'Authorization': 'Bearer ' + SUPABASE_ANON_KEY,
    'Content-Type': 'application/json',
    'Prefer': 'return=representation'
};

// ---- Supabase Helper Functions ----

const db = {
    // SELECT * FROM table WHERE conditions
    async select(table, columns = '*', filters = {}, options = {}) {
        let url = `${supabaseRestUrl}/${table}?select=${columns}`;
        
        for (const [key, value] of Object.entries(filters)) {
            if (typeof value === 'object' && value !== null) {
                // Handle operators like { column: { op: 'in', value: '(a,b)' } }
                url += `&${key}=${value.op}.${value.value}`;
            } else {
                url += `&${key}=eq.${encodeURIComponent(value)}`;
            }
        }
        
        if (options.order) {
            url += `&order=${options.order}`;
        }
        if (options.limit) {
            url += `&limit=${options.limit}`;
        }
        
        const res = await fetch(url, { headers: supabaseHeaders });
        if (!res.ok) {
            const err = await res.json();
            throw new Error(err.message || 'Database query failed');
        }
        return await res.json();
    },

    // INSERT INTO table
    async insert(table, data) {
        const url = `${supabaseRestUrl}/${table}`;
        const res = await fetch(url, {
            method: 'POST',
            headers: { ...supabaseHeaders, 'Prefer': 'return=representation' },
            body: JSON.stringify(data)
        });
        if (!res.ok) {
            const err = await res.json();
            throw new Error(err.message || 'Insert failed');
        }
        return await res.json();
    },

    // UPDATE table SET ... WHERE ...
    async update(table, data, filters = {}) {
        let url = `${supabaseRestUrl}/${table}?`;
        const filterParts = [];
        for (const [key, value] of Object.entries(filters)) {
            filterParts.push(`${key}=eq.${encodeURIComponent(value)}`);
        }
        url += filterParts.join('&');
        
        const res = await fetch(url, {
            method: 'PATCH',
            headers: { ...supabaseHeaders, 'Prefer': 'return=representation' },
            body: JSON.stringify(data)
        });
        if (!res.ok) {
            const err = await res.json();
            throw new Error(err.message || 'Update failed');
        }
        return await res.json();
    },

    // DELETE FROM table WHERE ...
    async delete(table, filters = {}) {
        let url = `${supabaseRestUrl}/${table}?`;
        const filterParts = [];
        for (const [key, value] of Object.entries(filters)) {
            filterParts.push(`${key}=eq.${encodeURIComponent(value)}`);
        }
        url += filterParts.join('&');
        
        const res = await fetch(url, {
            method: 'DELETE',
            headers: supabaseHeaders
        });
        if (!res.ok) {
            const err = await res.json();
            throw new Error(err.message || 'Delete failed');
        }
        return true;
    },

    // Raw query with custom URL params
    async rawGet(table, queryString) {
        const url = `${supabaseRestUrl}/${table}?${queryString}`;
        const res = await fetch(url, { headers: supabaseHeaders });
        if (!res.ok) {
            const err = await res.json();
            throw new Error(err.message || 'Query failed');
        }
        return await res.json();
    }
};

// ---- Auth Helper (stores user session in localStorage) ----

function getCurrentUser() {
    const userStr = localStorage.getItem('currentUser');
    if (!userStr) return null;
    return JSON.parse(userStr);
}

function requireAuth(allowedRoles = []) {
    const user = getCurrentUser();
    if (!user) {
        window.location.href = '/login.html';
        return null;
    }
    if (allowedRoles.length > 0 && !allowedRoles.includes(user.role)) {
        window.location.href = '/login.html';
        return null;
    }
    return user;
}

function logout() {
    localStorage.removeItem('currentUser');
    localStorage.removeItem('token');
    localStorage.removeItem('role');
    localStorage.removeItem('username');
    window.location.href = '/login.html';
}

// Helper to get current timestamp
function now() {
    return new Date().toISOString();
}
