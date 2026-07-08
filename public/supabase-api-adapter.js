// supabase-api-adapter.js
// This adapter intercepts all fetch('/api/...') calls and routes them directly to Supabase
// No backend server needed — everything happens in the browser!

(function() {
    const originalFetch = window.fetch;
    const user = JSON.parse(localStorage.getItem('currentUser') || 'null');

    window.fetch = async function(url, options = {}) {
        // Only intercept our API calls and auth routes
        if (typeof url !== 'string') return originalFetch(url, options);
        
        // Skip non-API calls (like CDN resources)
        if (!url.startsWith('/') && !url.startsWith('http://localhost') && !url.startsWith('http://127.0.0.1')) {
            return originalFetch(url, options);
        }

        const method = (options.method || 'GET').toUpperCase();
        let body = null;
        if (options.body) {
            try { body = JSON.parse(options.body); } catch(e) { body = options.body; }
        }

        // Strip query params for matching
        const [path, queryString] = url.split('?');
        const params = new URLSearchParams(queryString || '');

        try {
            let result = await routeRequest(path, method, body, params);
            // Return a fake Response object
            return new Response(JSON.stringify(result.data), {
                status: result.status || 200,
                headers: { 'Content-Type': 'application/json' }
            });
        } catch (err) {
            console.error('API Adapter Error:', path, err);
            return new Response(JSON.stringify({ message: err.message || 'Server error' }), {
                status: err.status || 500,
                headers: { 'Content-Type': 'application/json' }
            });
        }
    };

    async function routeRequest(path, method, body, params) {
        const user = JSON.parse(localStorage.getItem('currentUser') || 'null');
        const username = user ? user.username : 'system';

        // ---- AUTH ROUTES ----
        if (path === '/login' && method === 'POST') {
            return await handleLogin(body);
        }
        if (path === '/me') {
            if (!user) throw { status: 401, message: 'Not authenticated' };
            return { data: { username: user.username, role: user.role } };
        }
        if (path === '/dashboard-stats') {
            return await handleDashboardStats();
        }
        if (path === '/change-password' && method === 'POST') {
            return await handleChangePassword(body);
        }
        if (path === '/generate-otp' && method === 'POST') {
            return { data: { message: 'OTP feature requires email server. Use Change Password instead.' }, status: 400 };
        }
        if (path === '/reset-password' && method === 'POST') {
            return await handleResetPassword(body);
        }

        // ---- PROJECTS ----
        if (path === '/api/projects' && method === 'GET') {
            const data = await db.select('projects', '*');
            return { data };
        }
        if (path === '/api/projects' && method === 'POST') {
            const now_ts = now();
            const data = await db.insert('projects', {
                name: body.name, status: body.status || 'active', revenue: body.revenue || 0,
                created_by: username, updated_by: username, created_at: now_ts, updated_at: now_ts
            });
            return { data: data[0] };
        }
        
        // /api/projects/:id
        const projectMatch = path.match(/^\/api\/projects\/(\d+)$/);
        if (projectMatch) {
            const id = parseInt(projectMatch[1]);
            if (method === 'PUT') {
                const data = await db.update('projects', {
                    name: body.name, status: body.status, revenue: body.revenue,
                    updated_by: username, updated_at: now()
                }, { id });
                return { data: data[0] };
            }
            if (method === 'DELETE') {
                await db.delete('projects', { id });
                return { data: { message: 'Deleted' } };
            }
            if (method === 'GET') {
                const data = await db.select('projects', '*', { id });
                return { data: data[0] };
            }
        }

        // /api/projects/:id/pdf
        const projectPdfMatch = path.match(/^\/api\/projects\/(\d+)\/pdf$/);
        if (projectPdfMatch && method === 'GET') {
            return { data: { message: 'PDF generation requires server-side processing' }, status: 501 };
        }

        // ---- USERS ----
        if (path === '/api/users' && method === 'GET') {
            const data = await db.select('users', 'id,username,role,linked_client,committed_amount,profit_percentage');
            return { data };
        }
        if (path === '/api/users' && method === 'POST') {
            // Check if username exists
            const existing = await db.select('users', 'id', { username: body.username });
            if (existing.length > 0) throw { status: 400, message: 'Username already exists' };
            const data = await db.insert('users', {
                username: body.username, password: body.password, role: body.role,
                linked_client: body.linked_client || null,
                committed_amount: body.committed_amount || 0,
                profit_percentage: body.profit_percentage || 0
            });
            return { data: data[0] };
        }

        // /api/users/:id
        const userMatch = path.match(/^\/api\/users\/(\d+)$/);
        if (userMatch) {
            const id = parseInt(userMatch[1]);
            if (method === 'PUT') {
                const updateData = {
                    username: body.username, role: body.role,
                    linked_client: body.linked_client || null,
                    committed_amount: body.committed_amount || 0,
                    profit_percentage: body.profit_percentage || 0
                };
                if (body.password) updateData.password = body.password;
                const data = await db.update('users', updateData, { id });
                return { data: data[0] };
            }
            if (method === 'DELETE') {
                await db.delete('users', { id });
                return { data: { message: 'User deleted' } };
            }
        }

        // /api/users/:id/linked-client
        const linkedClientMatch = path.match(/^\/api\/users\/(\d+)\/linked-client$/);
        if (linkedClientMatch && method === 'PUT') {
            const id = parseInt(linkedClientMatch[1]);
            const data = await db.update('users', { linked_client: body.linked_client }, { id });
            return { data: data[0] };
        }

        // /api/users/:id/investor-profile
        const investorProfileMatch = path.match(/^\/api\/users\/(\d+)\/investor-profile$/);
        if (investorProfileMatch && method === 'PUT') {
            const id = parseInt(investorProfileMatch[1]);
            const data = await db.update('users', {
                committed_amount: body.committed_amount || 0,
                profit_percentage: body.profit_percentage || 0
            }, { id });
            return { data: data[0] };
        }

        // ---- INVESTORS ----
        if (path === '/api/investors' && method === 'GET') {
            const data = await db.rawGet('users', 'select=id,username,committed_amount,profit_percentage&role=eq.Investor');
            return { data };
        }

        // ---- CLIENTS ----
        if (path === '/api/clients' && (method === 'GET' || method === 'POST')) {
            if (method === 'GET') {
                const data = await db.select('clients', '*');
                return { data };
            }
            if (method === 'POST') {
                const now_ts = now();
                const data = await db.insert('clients', {
                    name: body.name, abbreviation: body.abbreviation,
                    mobile: body.mobile || '', address: body.address || '',
                    created_by: username, updated_by: username, created_at: now_ts, updated_at: now_ts
                });
                return { data: data[0] };
            }
        }

        // /api/clients/:id
        const clientMatch = path.match(/^\/api\/clients\/(\d+)$/);
        if (clientMatch) {
            const id = parseInt(clientMatch[1]);
            if (method === 'PUT') {
                const data = await db.update('clients', {
                    name: body.name, abbreviation: body.abbreviation,
                    mobile: body.mobile, address: body.address,
                    updated_by: username, updated_at: now()
                }, { id });
                return { data: data[0] };
            }
            if (method === 'DELETE') {
                await db.delete('clients', { id });
                return { data: { message: 'Deleted' } };
            }
        }

        // ---- GENERATE REF ----
        if (path === '/api/generate_ref' && method === 'GET') {
            const clientId = params.get('client_id');
            const clients = await db.select('clients', 'abbreviation', { id: clientId });
            const abbr = clients.length > 0 ? clients[0].abbreviation : 'UNK';
            const allQuotations = await db.select('quotations', 'id');
            const count = allQuotations.length + 1;
            const ref = `HGS/${abbr}/${String(count).padStart(4, '0')}`;
            return { data: { ref_number: ref } };
        }

        // ---- QUOTATIONS ----
        if (path === '/api/quotations' && method === 'GET') {
            const data = await db.rawGet('quotations', 'select=id,client_name,subject,total_amount,created_at,data&order=id.desc');
            return { data };
        }
        if (path === '/api/quotations' && method === 'POST') {
            const now_ts = now();
            const data = await db.insert('quotations', {
                client_name: body.client_name, client_id: body.client_id,
                subject: body.subject, total_amount: body.total_amount,
                data: typeof body.data === 'string' ? body.data : JSON.stringify(body.data),
                created_by: username, updated_by: username, created_at: now_ts, updated_at: now_ts
            });
            return { data: data[0] };
        }

        // /api/quotations/:id
        const quoteMatch = path.match(/^\/api\/quotations\/(\d+)$/);
        if (quoteMatch) {
            const id = parseInt(quoteMatch[1]);
            if (method === 'GET') {
                const data = await db.select('quotations', '*', { id });
                return { data: data[0] };
            }
            if (method === 'PUT') {
                const updateData = {
                    client_name: body.client_name, client_id: body.client_id,
                    subject: body.subject, total_amount: body.total_amount,
                    data: typeof body.data === 'string' ? body.data : JSON.stringify(body.data),
                    updated_by: username, updated_at: now()
                };
                const data = await db.update('quotations', updateData, { id });
                return { data: data[0] };
            }
            if (method === 'DELETE') {
                await db.delete('quotations', { id });
                return { data: { message: 'Deleted' } };
            }
        }

        // /api/quotations/:id/status
        const quoteStatusMatch = path.match(/^\/api\/quotations\/(\d+)\/status$/);
        if (quoteStatusMatch && method === 'PUT') {
            const id = parseInt(quoteStatusMatch[1]);
            const rows = await db.select('quotations', 'data', { id });
            if (!rows.length) throw { status: 404, message: 'Not found' };
            let qData = typeof rows[0].data === 'string' ? JSON.parse(rows[0].data) : rows[0].data;
            qData.status = body.status;
            // Handle earnest money creation on approval
            if (body.status === 'approved' && qData.ref_number && qData.earnest_money_amount) {
                const existing = await db.rawGet('earnest_money', `select=id&quotation_ref=eq.${encodeURIComponent(qData.ref_number)}`);
                if (existing.length === 0) {
                    const now_ts = now();
                    const emData = {
                        client_name: rows[0].client_name || qData.client_name || '',
                        quotation_ref: qData.ref_number,
                        amount: qData.earnest_money_amount,
                        status: 'pending',
                        data: JSON.stringify({ notes: 'Auto-created from approved quotation' }),
                        created_by: username, updated_by: username, created_at: now_ts, updated_at: now_ts
                    };
                    await db.insert('earnest_money', emData);
                }
            }
            await db.update('quotations', { data: JSON.stringify(qData), updated_by: username, updated_at: now() }, { id });
            return { data: { message: 'Status updated' } };
        }

        // /api/quotations/:id/assign-investor
        const assignInvestorMatch = path.match(/^\/api\/quotations\/(\d+)\/assign-investor$/);
        if (assignInvestorMatch && method === 'PUT') {
            const id = parseInt(assignInvestorMatch[1]);
            const investorId = body.investor_id;
            // Get investor info
            const investors = await db.select('users', 'username,profit_percentage', { id: investorId });
            if (!investors.length) throw { status: 404, message: 'Investor not found' };
            const investor = investors[0];
            // Get quotation data
            const rows = await db.select('quotations', 'data', { id });
            if (!rows.length) throw { status: 404, message: 'Quotation not found' };
            let qData = typeof rows[0].data === 'string' ? JSON.parse(rows[0].data) : rows[0].data;
            qData.investor_id = investorId;
            qData.investor_name = investor.username;
            qData.investor_profit_percentage = investor.profit_percentage;
            qData.investor_notification = true;
            await db.update('quotations', { data: JSON.stringify(qData), updated_by: username, updated_at: now() }, { id });
            return { data: { message: 'Investor assigned' } };
        }

        // /api/quotations/:id/profit-shares
        const profitSharesMatch = path.match(/^\/api\/quotations\/(\d+)\/profit-shares$/);
        if (profitSharesMatch && method === 'PUT') {
            const id = parseInt(profitSharesMatch[1]);
            const rows = await db.select('quotations', 'data', { id });
            if (!rows.length) throw { status: 404, message: 'Not found' };
            let qData = typeof rows[0].data === 'string' ? JSON.parse(rows[0].data) : rows[0].data;
            qData.company_profit_share = body.company_profit_share;
            qData.investor_profit_share = body.investor_profit_share;
            await db.update('quotations', { data: JSON.stringify(qData), updated_by: username, updated_at: now() }, { id });
            return { data: { message: 'Profit shares updated' } };
        }

        // /api/quotations/:id/toggle-work-completed
        const toggleWorkMatch = path.match(/^\/api\/quotations\/(\d+)\/toggle-work-completed$/);
        if (toggleWorkMatch && method === 'PUT') {
            const id = parseInt(toggleWorkMatch[1]);
            const rows = await db.select('quotations', 'data', { id });
            if (!rows.length) throw { status: 404, message: 'Not found' };
            let qData = typeof rows[0].data === 'string' ? JSON.parse(rows[0].data) : rows[0].data;
            qData.work_completed = !qData.work_completed;
            await db.update('quotations', { data: JSON.stringify(qData), updated_by: username, updated_at: now() }, { id });
            return { data: { message: 'Toggled', work_completed: qData.work_completed } };
        }

        // /api/quotations/:id/toggle-invoiced
        const toggleInvoicedMatch = path.match(/^\/api\/quotations\/(\d+)\/toggle-invoiced$/);
        if (toggleInvoicedMatch && method === 'PUT') {
            const id = parseInt(toggleInvoicedMatch[1]);
            const rows = await db.select('quotations', 'data', { id });
            if (!rows.length) throw { status: 404, message: 'Not found' };
            let qData = typeof rows[0].data === 'string' ? JSON.parse(rows[0].data) : rows[0].data;
            qData.invoiced = !qData.invoiced;
            await db.update('quotations', { data: JSON.stringify(qData), updated_by: username, updated_at: now() }, { id });
            return { data: { message: 'Toggled', invoiced: qData.invoiced } };
        }

        // /api/quotations/:id/wopo
        const wopoMatch = path.match(/^\/api\/quotations\/(\d+)\/wopo$/);
        if (wopoMatch && method === 'PUT') {
            const id = parseInt(wopoMatch[1]);
            const rows = await db.select('quotations', 'data', { id });
            if (!rows.length) throw { status: 404, message: 'Not found' };
            let qData = typeof rows[0].data === 'string' ? JSON.parse(rows[0].data) : rows[0].data;
            qData.work_order = body.work_order || qData.work_order;
            qData.purchase_order = body.purchase_order || qData.purchase_order;
            await db.update('quotations', { data: JSON.stringify(qData), updated_by: username, updated_at: now() }, { id });
            return { data: { message: 'WO/PO updated' } };
        }

        // /api/quotations/:id/acknowledge-notification
        const ackNotifMatch = path.match(/^\/api\/quotations\/(\d+)\/acknowledge-notification$/);
        if (ackNotifMatch && method === 'PUT') {
            const id = parseInt(ackNotifMatch[1]);
            const rows = await db.select('quotations', 'data', { id });
            if (!rows.length) throw { status: 404, message: 'Not found' };
            let qData = typeof rows[0].data === 'string' ? JSON.parse(rows[0].data) : rows[0].data;
            qData.investor_notification = false;
            await db.update('quotations', { data: JSON.stringify(qData), updated_by: username, updated_at: now() }, { id });
            return { data: { message: 'Acknowledged' } };
        }

        // /api/quotations/:id/acknowledge-admin-notification
        const ackAdminMatch = path.match(/^\/api\/quotations\/(\d+)\/acknowledge-admin-notification$/);
        if (ackAdminMatch && method === 'PUT') {
            const id = parseInt(ackAdminMatch[1]);
            const rows = await db.select('quotations', 'data', { id });
            if (!rows.length) throw { status: 404, message: 'Not found' };
            let qData = typeof rows[0].data === 'string' ? JSON.parse(rows[0].data) : rows[0].data;
            qData.admin_notification = false;
            await db.update('quotations', { data: JSON.stringify(qData), updated_by: username, updated_at: now() }, { id });
            return { data: { message: 'Acknowledged' } };
        }

        // /api/quotations/:id/investor-status
        const investorStatusMatch = path.match(/^\/api\/quotations\/(\d+)\/investor-status$/);
        if (investorStatusMatch && method === 'PUT') {
            const id = parseInt(investorStatusMatch[1]);
            const rows = await db.select('quotations', 'data', { id });
            if (!rows.length) throw { status: 404, message: 'Not found' };
            let qData = typeof rows[0].data === 'string' ? JSON.parse(rows[0].data) : rows[0].data;
            qData.investor_status = body.investor_status;
            qData.admin_notification = true;
            await db.update('quotations', { data: JSON.stringify(qData), updated_by: username, updated_at: now() }, { id });
            return { data: { message: 'Investor status updated' } };
        }

        // /api/quotations/:id/qna
        const qnaMatch = path.match(/^\/api\/quotations\/(\d+)\/qna$/);
        if (qnaMatch && method === 'POST') {
            const id = parseInt(qnaMatch[1]);
            const rows = await db.select('quotations', 'data', { id });
            if (!rows.length) throw { status: 404, message: 'Not found' };
            let qData = typeof rows[0].data === 'string' ? JSON.parse(rows[0].data) : rows[0].data;
            if (!qData.qna) qData.qna = [];
            qData.qna.push({
                question: body.question || body.message,
                answer: body.answer || '',
                asked_by: username,
                timestamp: now()
            });
            // Set notification flags
            if (user && user.role === 'Investor') {
                qData.admin_notification = true;
            } else {
                qData.investor_notification = true;
            }
            await db.update('quotations', { data: JSON.stringify(qData), updated_by: username, updated_at: now() }, { id });
            return { data: { message: 'Q&A added' } };
        }

        // /api/quotations/:id/pdf  
        const quotePdfMatch = path.match(/^\/api\/quotations\/(\d+)\/pdf$/);
        if (quotePdfMatch && method === 'GET') {
            return { data: { message: 'PDF generation requires server. Use browser print instead.' }, status: 501 };
        }

        // ---- INVESTOR PROJECTS ----
        if (path === '/api/investor/projects' && method === 'GET') {
            if (!user) throw { status: 401, message: 'Not authenticated' };
            const investorData = await db.select('users', 'committed_amount,profit_percentage', { id: user.id });
            const allQuotations = await db.select('quotations', '*');
            const allExpenses = await db.rawGet('expenses', 'select=*&type=eq.project');
            
            const assignedProjects = [];
            allQuotations.forEach(q => {
                try {
                    const d = typeof q.data === 'string' ? JSON.parse(q.data) : q.data;
                    if (d && d.investor_id == user.id) {
                        assignedProjects.push({ ...q, data: d });
                    }
                } catch(e) {}
            });

            return { data: {
                committed_amount: investorData.length ? investorData[0].committed_amount : 0,
                profit_percentage: investorData.length ? investorData[0].profit_percentage : 0,
                projects: assignedProjects,
                expenses: allExpenses
            }};
        }

        // ---- EARNEST MONEY ----
        if (path === '/api/earnest-money' && (method === 'GET' || method === 'POST')) {
            if (method === 'GET') {
                const data = await db.rawGet('earnest_money', 'select=*&order=id.desc');
                return { data };
            }
            if (method === 'POST') {
                const now_ts = now();
                const data = await db.insert('earnest_money', {
                    client_name: body.client_name, quotation_ref: body.quotation_ref,
                    amount: body.amount, status: body.status || 'pending',
                    data: typeof body.data === 'string' ? body.data : JSON.stringify(body.data || {}),
                    created_by: username, updated_by: username, created_at: now_ts, updated_at: now_ts
                });
                return { data: data[0] };
            }
        }

        // /api/earnest-money/:id/status
        const emStatusMatch = path.match(/^\/api\/earnest-money\/(\d+)\/status$/);
        if (emStatusMatch && method === 'PUT') {
            const id = parseInt(emStatusMatch[1]);
            const data = await db.update('earnest_money', { status: body.status, updated_by: username, updated_at: now() }, { id });
            return { data: data[0] };
        }

        // /api/earnest-money/:id
        const emMatch = path.match(/^\/api\/earnest-money\/(\d+)$/);
        if (emMatch) {
            const id = parseInt(emMatch[1]);
            if (method === 'DELETE') {
                await db.delete('earnest_money', { id });
                return { data: { message: 'Deleted' } };
            }
            if (method === 'GET') {
                const data = await db.select('earnest_money', '*', { id });
                return { data: data[0] };
            }
        }

        // /api/earnest-money/:id/pdf (GET or POST)
        const emPdfMatch = path.match(/^\/api\/earnest-money\/(\d+)\/pdf$/);
        if (emPdfMatch) {
            if (method === 'GET') {
                const data = await db.select('earnest_money', '*', { id: parseInt(emPdfMatch[1]) });
                return { data: data[0] };
            }
            if (method === 'POST') {
                // Save PDF data
                const id = parseInt(emPdfMatch[1]);
                await db.update('earnest_money', {
                    data: typeof body.data === 'string' ? body.data : JSON.stringify(body),
                    updated_by: username, updated_at: now()
                }, { id });
                return { data: { message: 'Saved' } };
            }
        }

        // ---- EXPENSES ----
        if (path === '/api/expenses' && (method === 'GET' || method === 'POST')) {
            if (method === 'GET') {
                const data = await db.rawGet('expenses', 'select=*&type=eq.project&order=id.desc');
                return { data };
            }
            if (method === 'POST') {
                const now_ts = now();
                const data = await db.insert('expenses', {
                    type: body.type || 'project', amount: body.amount,
                    data: typeof body.data === 'string' ? body.data : JSON.stringify(body.data || {}),
                    created_by: username, updated_by: username, created_at: now_ts, updated_at: now_ts
                });
                return { data: data[0] };
            }
        }

        // /api/expenses/:id
        const expenseMatch = path.match(/^\/api\/expenses\/(\d+)$/);
        if (expenseMatch) {
            const id = parseInt(expenseMatch[1]);
            if (method === 'PUT') {
                const data = await db.update('expenses', {
                    amount: body.amount,
                    data: typeof body.data === 'string' ? body.data : JSON.stringify(body.data || {}),
                    updated_by: username, updated_at: now()
                }, { id });
                return { data: data[0] };
            }
            if (method === 'DELETE') {
                await db.delete('expenses', { id });
                return { data: { message: 'Deleted' } };
            }
        }

        // ---- INVOICES ----
        if (path === '/api/invoices' && method === 'GET') {
            const data = await db.rawGet('invoices', 'select=*&order=id.desc');
            return { data };
        }
        if (path === '/api/invoices' && method === 'POST') {
            const now_ts = now();
            // Generate invoice number
            const existing = await db.rawGet('invoices', `select=id&type=eq.${encodeURIComponent(body.type)}`);
            const count = existing.length + 1;
            const invNumber = `${body.type}-${String(count).padStart(4, '0')}`;
            
            const invData = typeof body.data === 'object' ? body.data : {};
            invData.invoice_number = invNumber;
            
            const data = await db.insert('invoices', {
                type: body.type, status: body.status || 'pending', amount: body.amount,
                data: JSON.stringify(invData),
                created_by: username, updated_by: username, created_at: now_ts, updated_at: now_ts
            });
            return { data: data[0] };
        }

        // /api/invoices/:id
        const invoiceMatch = path.match(/^\/api\/invoices\/(\d+)$/);
        if (invoiceMatch) {
            const id = parseInt(invoiceMatch[1]);
            if (method === 'DELETE') {
                await db.delete('invoices', { id });
                return { data: { message: 'Deleted' } };
            }
        }

        // /api/invoices/:id/tax
        const invoiceTaxMatch = path.match(/^\/api\/invoices\/(\d+)\/tax$/);
        if (invoiceTaxMatch && method === 'PUT') {
            const id = parseInt(invoiceTaxMatch[1]);
            const rows = await db.select('invoices', 'data', { id });
            if (!rows.length) throw { status: 404, message: 'Not found' };
            let invData = typeof rows[0].data === 'string' ? JSON.parse(rows[0].data) : rows[0].data;
            invData.tax = body.tax;
            await db.update('invoices', { data: JSON.stringify(invData), updated_by: username, updated_at: now() }, { id });
            return { data: { message: 'Tax updated' } };
        }

        // ---- FALLBACK ----
        console.warn('Unhandled API route:', method, path);
        return { data: { message: `Route ${method} ${path} not implemented in client adapter` }, status: 501 };
    }

    // ---- Helper Handlers ----

    async function handleLogin(body) {
        const users = await db.select('users', '*', { username: body.username });
        if (!users.length) throw { status: 401, message: 'Invalid credentials' };
        const user = users[0];
        if (user.password !== body.password) throw { status: 401, message: 'Invalid credentials' };
        
        const userData = {
            id: user.id, username: user.username, role: user.role,
            linked_client: user.linked_client,
            committed_amount: user.committed_amount,
            profit_percentage: user.profit_percentage
        };
        localStorage.setItem('currentUser', JSON.stringify(userData));
        localStorage.setItem('token', 'direct-supabase-session');
        localStorage.setItem('role', user.role);
        localStorage.setItem('username', user.username);

        return { data: { token: 'direct-supabase-session', role: user.role, message: 'Login successful' } };
    }

    async function handleDashboardStats() {
        const [projects, projectExpenses, companyExpenses, quotationsRaw, invoices, taxes, earnestMoney] = await Promise.all([
            db.select('projects', '*'),
            db.rawGet('expenses', 'select=*&type=eq.project'),
            db.rawGet('expenses', 'select=*&type=eq.company'),
            db.select('quotations', '*'),
            db.select('invoices', '*'),
            db.select('taxes', '*'),
            db.select('earnest_money', '*')
        ]);

        const total_projects = projects.filter(p => p.status === 'approved').length;
        const active_projects = projects.filter(p => p.status === 'active').length;
        const total_revenue = projects.filter(p => ['approved','active','completed'].includes(p.status))
            .reduce((sum, p) => sum + (parseFloat(p.revenue) || 0), 0);
        const project_exp = projectExpenses.reduce((sum, e) => sum + (parseFloat(e.amount) || 0), 0);
        const company_exp = companyExpenses.reduce((sum, e) => sum + (parseFloat(e.amount) || 0), 0);
        
        let pending_quotations = 0;
        quotationsRaw.forEach(q => {
            try {
                const d = typeof q.data === 'string' ? JSON.parse(q.data) : q.data;
                if (d && d.status === 'pending') pending_quotations++;
            } catch(e) {}
        });

        return { data: {
            total_projects, active_projects, total_revenue,
            project_expenses: project_exp, company_expenses: company_exp,
            pending_invoices: invoices.filter(i => i.status === 'pending').length,
            pending_quotations,
            earnest_money: earnestMoney.reduce((s, e) => s + (parseFloat(e.amount) || 0), 0),
            cash_balance: total_revenue - project_exp - company_exp,
            tax_summary: {
                income_tax: taxes.filter(t => t.type === 'Income Tax').reduce((s, t) => s + (parseFloat(t.amount) || 0), 0),
                gst: taxes.filter(t => t.type === 'GST').reduce((s, t) => s + (parseFloat(t.amount) || 0), 0),
                srb: taxes.filter(t => t.type === 'SRB').reduce((s, t) => s + (parseFloat(t.amount) || 0), 0),
                withholding: taxes.filter(t => t.type === 'Withholding').reduce((s, t) => s + (parseFloat(t.amount) || 0), 0)
            }
        }};
    }

    async function handleChangePassword(body) {
        const users = await db.select('users', '*', { username: body.username });
        if (!users.length) throw { status: 404, message: 'User not found' };
        if (users[0].password !== body.old_password) throw { status: 401, message: 'Old password is incorrect' };
        await db.update('users', { password: body.new_password }, { id: users[0].id });
        return { data: { message: 'Password updated successfully' } };
    }

    async function handleResetPassword(body) {
        await db.update('users', { password: body.new_password }, { username: body.username });
        return { data: { message: 'Password reset successfully' } };
    }

})();
