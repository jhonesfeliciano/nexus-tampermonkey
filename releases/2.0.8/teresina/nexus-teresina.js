(() => {
    'use strict';

    // Release 2.0.7: compatibilidade com APEX 26.2 em que Distribuidor e Região
    // aparecem em linhas de controle separadas; preserva o dono ao ler a Região.

    const CONFIG = {
        firebaseBase: 'https://acompanhamentos-reta-final-default-rtdb.firebaseio.com',
        mainDataPath: 'Ciclo-semanas-setores/teresina',
        ecosystemKey: 'teresina',
        ecosystemName: 'TERESINA',
        integrationPath: 'Ciclo-semanas-integracao',
        pageId: '297',
        filterButtonId: 'B339887272933488317',
        distributorStatusItem: 'P297_STREPRESENTANTE',
        distributorItem: 'P297_IDREPRESENTANTE',
        noteTypeItem: 'P297_TIPONOTAS',
        reportTypeItem: 'P297_TIPORELATORIO',
        noteTypeValue: 'N',       // Não Atendidas
        reportTypeValue: 'D',     // Detalhada
        detailedRegionId: 'R340593524422423101',
        summarizedRegionId: 'R340232076211860292',
        pendingStorageKey: 'ciclosNotasPerdidasPendingCapture_teresina_V1',
        panelId: 'ciclos-tm-panel-teresina',
        requestPollMs: 10000,
        reportReadyTimeoutMs: 90000,
        paginationTimeoutMs: 30000,
        reportStableMs: 900,
        maxPaginationPages: 250
    };

    let panel = null;
    let profileSelect = null;
    let actionButton = null;
    let statusBox = null;
    let matchBox = null;
    let currentRequest = null;
    const cancellationSeenKey = CONFIG.pendingStorageKey + '_lastCancelNotified';
    const scriptStartTime = Date.now();
    const observedRequestIds = new Set();
    let availableProfiles = [];
    let pollingTimer = null;
    let isBusy = false;
    let initialized = false;

    try {
        if (typeof GM_registerMenuCommand === 'function') {
            GM_registerMenuCommand('Abrir painel CICLOS TERESINA', () => {
                if (!isTargetPage()) {
                    window.alert('Esta não parece ser a página Notas Perdidas (página 297). Abra essa página e tente novamente.');
                    return;
                }
                startIntegration(true).catch(console.error);
            });
        }
    } catch (error) {
        console.debug('[CICLOS/TERESINA] Menu não disponível:', error);
    }

    waitForTargetPage(120000)
        .then(found => {
            if (!found) {
                console.info('[CICLOS/TERESINA] Página 297 não detectada. O script permaneceu inativo nesta aba.');
                return;
            }
            return startIntegration(false);
        })
        .catch(error => {
            console.error('[CICLOS/TERESINA] Falha na inicialização:', error);
            if (isTargetPage()) {
                ensurePanel();
                setStatus(`Erro ao iniciar: ${error.message}`, 'error');
            }
        });

    async function startIntegration(forceOpen = false) {
        if (initialized) {
            ensurePanel();
            if (forceOpen && panel) panel.classList.remove('ciclos-min');
            return;
        }
        initialized = true;
        ensurePanel();
        if (forceOpen && panel) panel.classList.remove('ciclos-min');
        await init();
    }

    // CANCELAMENTO V1: apenas solicitação de Notas Perdidas; nunca interfere em Compra/Ticket.
    function isNotesRequest(request) {
        return !!request && request.type !== 'purchaseMetrics';
    }


    function showCancelModal(profile) {
        const modalId = `${CONFIG.panelId}-cancel-modal`;
        const styleId = `${modalId}-style`;
        document.getElementById(modalId)?.remove();
        if (!document.getElementById(styleId)) {
            const m = `#${modalId}`;
            const style = document.createElement('style');
            style.id = styleId;
            style.textContent = `
                ${m}{position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(15,23,42,.55);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);font-family:'Plus Jakarta Sans',system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;-webkit-font-smoothing:antialiased;animation:ciclos-fade .25s ease both}
                ${m} *{box-sizing:border-box;font-family:inherit}
                ${m} .ciclos-modal-card{width:100%;max-width:400px;padding:28px 24px 22px;border-radius:22px;background:#fff;color:#0f172a;text-align:center;box-shadow:0 30px 80px -20px rgba(15,23,42,.55);animation:ciclos-pop .38s cubic-bezier(.16,1,.3,1) both}
                ${m} .ciclos-modal-ico{width:60px;height:60px;margin:0 auto 16px;display:grid;place-items:center;border-radius:50%;background:#fef2f2;color:#dc2626;box-shadow:0 0 0 8px #fff5f5}
                ${m} .ciclos-modal-ico svg{width:28px;height:28px}
                ${m} h3{margin:0 0 8px;font-size:19px;font-weight:800;letter-spacing:-.2px;color:#0f172a}
                ${m} p{margin:0 0 22px;font-size:13.5px;line-height:1.6;color:#475569}
                ${m} p strong{font-weight:700;color:#0f172a}
                ${m} button{width:100%;height:46px;margin:0;border:0;border-radius:13px;background:linear-gradient(135deg,#dc2626,#ef4444);color:#fff;font-size:14px;font-weight:700;cursor:pointer;box-shadow:0 10px 24px -8px rgba(220,38,38,.6);transition:transform .15s,filter .2s}
                ${m} button:hover{transform:translateY(-1px);filter:brightness(1.06)}
                ${m} button:focus-visible{outline:3px solid rgba(220,38,38,.35);outline-offset:3px}
                @keyframes ciclos-fade{from{opacity:0}to{opacity:1}}
                @keyframes ciclos-pop{from{opacity:0;transform:translateY(12px) scale(.96)}to{opacity:1;transform:none}}
                @media (prefers-reduced-motion:reduce){${m},${m} *{animation:none!important;transition:none!important}}
            `;
            (document.head || document.documentElement).appendChild(style);
        }

        const overlay = document.createElement('div');
        overlay.id = modalId;
        overlay.setAttribute('role', 'alertdialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-labelledby', `${modalId}-title`);
        const card = document.createElement('div');
        card.className = 'ciclos-modal-card';
        const ico = document.createElement('div');
        ico.className = 'ciclos-modal-ico';
        ico.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/></svg>';
        const title = document.createElement('h3');
        title.id = `${modalId}-title`;
        title.textContent = 'Solicitação cancelada';
        const detail = document.createElement('p');
        const who = document.createElement('strong');
        who.textContent = `“${profile || 'distribuidor'}”`;
        detail.append('O pedido de Notas Perdidas de ', who, ' foi cancelado pelo Nexus. O script está zerado e aguardando outra solicitação.');
        const ok = document.createElement('button');
        ok.type = 'button';
        ok.textContent = 'OK, entendi';
        const close = () => {
            document.removeEventListener('keydown', onKey, true);
            overlay.remove();
        };
        const onKey = event => { if (event.key === 'Escape') close(); };
        ok.onclick = close;
        document.addEventListener('keydown', onKey, true);
        card.append(ico, title, detail, ok);
        overlay.appendChild(card);
        document.body.appendChild(overlay);
        ok.focus();
    }

    function showCancellationNotice(request) {
        if (!request || !isNotesRequest(request)) return;
        const id = String(request.requestId || '');
        if (!id || GM_getValue(cancellationSeenKey, '') === id) return;
        GM_setValue(cancellationSeenKey, id);
        const capture = GM_getValue(CONFIG.pendingStorageKey, null);
        if (capture && String(capture.requestId) === id) GM_deleteValue(CONFIG.pendingStorageKey);
        if (currentRequest && String(currentRequest.requestId) === id) currentRequest = null;
        isBusy = false;
        if (actionButton) { unlockPanel(); actionButton.textContent = 'Filtrar e enviar dados'; }
        setStatus('Solicitação cancelada. Aguardando nova solicitação do Nexus.', 'warning');
        if (matchBox) matchBox.textContent = 'Aguardando nova solicitação.';
        showCancelModal(request.profile);
    }

    function scanCancelledRequests(requests) {
        for (const request of requests) {
            if (request.status !== 'cancelled' || !isNotesRequest(request)) continue;
            const cancelledAt = Number(request.cancelledAt || 0);
            const capture = GM_getValue(CONFIG.pendingStorageKey, null);
            const tracked = observedRequestIds.has(String(request.requestId))
                || (currentRequest && currentRequest.requestId === request.requestId)
                || (capture && capture.requestId === request.requestId)
                || (cancelledAt >= scriptStartTime);
            if (tracked) showCancellationNotice(request);
        }
        for (const request of requests) {
            if (request.status === 'pending' && isNotesRequest(request)) observedRequestIds.add(String(request.requestId));
        }
    }

    function cancelledError(request) {
        const error = new Error('Solicitação cancelada ou substituída no Firebase.');
        error.name = 'CiclosCancelled';
        error.cancelledRequest = request;
        return error;
    }



    // Finalização condicional (ETag RTDB): uma confirmação de cancelamento nunca vira "done" por PATCH atrasado.
    async function finishRequestIfPending(capture, fields) {
        const key = capture.requestKey || capture.profileKey;
        const url = `${CONFIG.firebaseBase}/${CONFIG.integrationPath}/requests/${key}.json`;
        for (let attempt = 0; attempt < 3; attempt++) {
            const snapshot = await new Promise((resolve, reject) => GM_xmlhttpRequest({
                method:'GET', url, headers:{'X-Firebase-ETag':'true'}, timeout:30000,
                onload(r) {
                    if (r.status !== 200) return reject(new Error(`Firebase HTTP ${r.status}`));
                    const etag = /^etag:\s*(.+)$/im.exec(r.responseHeaders || '')?.[1]?.trim();
                    if (!etag) return reject(new Error('Firebase não retornou ETag para conclusão segura.'));
                    try { resolve({value:JSON.parse(r.responseText), etag}); } catch(e) { reject(e); }
                }, onerror:()=>reject(new Error('Erro de conexão com o Firebase.')),
                ontimeout:()=>reject(new Error('Tempo esgotado no Firebase.'))
            }));
            if (!snapshot.value || snapshot.value.requestId !== capture.requestId || snapshot.value.status !== 'pending') {
                throw cancelledError(snapshot.value?.status === 'cancelled' ? snapshot.value : {
                    requestId:capture.requestId, profile:capture.profile, type:'system'
                });
            }
            const updated = {...snapshot.value, ...fields};
            const status = await new Promise((resolve,reject) => GM_xmlhttpRequest({
                method:'PUT', url,
                headers:{'Content-Type':'application/json','If-Match':snapshot.etag},
                data:JSON.stringify(updated), timeout:30000,
                onload:r=>resolve(r.status),
                onerror:()=>reject(new Error('Falha de rede ao concluir solicitação.')),
                ontimeout:()=>reject(new Error('Tempo esgotado ao concluir solicitação.'))
            }));
            if (status >= 200 && status < 300) return;
            if (status !== 412) throw new Error(`Firebase HTTP ${status} ao concluir solicitação.`);
        }
        throw new Error('Solicitação alterada durante a conclusão. Nenhum status foi sobrescrito.');
    }

    async function guardActiveCapture(capture) {
        if (!capture || String(capture.requestId || '').startsWith('manual-')) return;
        const key = capture.requestKey || capture.profileKey;
        const request = await firebaseRequest('GET', `${CONFIG.integrationPath}/requests/${key}.json`);
        if (!request || String(request.requestId || '') !== String(capture.requestId || '') || request.status !== 'pending') {
            throw cancelledError(request && request.status === 'cancelled' ? request : {
                requestId:capture.requestId, profile:capture.profile, status:'cancelled', type:'system'
            });
        }
    }

    async function watchBusyCancellation() {
        const capture = GM_getValue(CONFIG.pendingStorageKey, null);
        const request = capture || currentRequest;
        if (!request || String(request.requestId || '').startsWith('manual-')) return;
        const key = request.requestKey || request.key || request.profileKey;
        const status = await firebaseRequest('GET', `${CONFIG.integrationPath}/requests/${key}.json`);
        if (status && status.requestId === request.requestId && status.status === 'cancelled') showCancellationNotice(status);
    }

    async function init() {
        const pendingCapture = GM_getValue(CONFIG.pendingStorageKey, null);
        // Poll sempre ativo, inclusive após recarregar enquanto o APEX termina o filtro.
        pollingTimer = window.setInterval(async () => {
            try {
                if (isBusy) await watchBusyCancellation();
                else await refreshContext(true);
            } catch (error) { console.warn('[NEXUS] Monitor de solicitações:', error); }
        }, 3500);
        if (pendingCapture) {
            isBusy = true;
            lockPanel('Verificando captura pendente...');
            await resumeCapture(pendingCapture);
        }
        await refreshContext(true);
    }

    function isTargetPage() {
        const markerIds = [
            CONFIG.distributorStatusItem,
            CONFIG.distributorItem,
            CONFIG.noteTypeItem,
            CONFIG.reportTypeItem,
            CONFIG.filterButtonId
        ];
        const markerCount = markerIds.reduce((total, id) => total + (document.getElementById(id) ? 1 : 0), 0);
        if (markerCount >= 2) return true;

        const hiddenPageId = document.getElementById('pFlowStepId')?.value;
        if (String(hiddenPageId || '') === CONFIG.pageId) return true;
        if (document.body?.classList.contains(`page-${CONFIG.pageId}`)) return true;

        const context = String(document.getElementById('pContext')?.value || '');
        if (new RegExp(`(?:^|:)${CONFIG.pageId}(?::|$)`).test(context)) return true;

        let decodedUrl = location.href;
        try { decodedUrl = decodeURIComponent(location.href); } catch {}
        return new RegExp(`(?:f\?p=[^#]*?:${CONFIG.pageId}(?::|$)|/page[-_]?${CONFIG.pageId}(?:[/?#]|$)|/${CONFIG.pageId}(?:[/?#]|$))`, 'i').test(decodedUrl);
    }

    function waitForTargetPage(timeoutMs) {
        if (isTargetPage()) return Promise.resolve(true);

        return new Promise(resolve => {
            const startedAt = Date.now();
            let settled = false;

            const finish = value => {
                if (settled) return;
                settled = true;
                observer.disconnect();
                window.clearInterval(timer);
                resolve(value);
            };

            const check = () => {
                if (isTargetPage()) finish(true);
                else if (Date.now() - startedAt >= timeoutMs) finish(false);
            };

            const observer = new MutationObserver(check);
            observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true });
            const timer = window.setInterval(check, 500);
            check();
        });
    }

    function ensurePanel() {
        if (document.getElementById(CONFIG.panelId)) {
            panel = document.getElementById(CONFIG.panelId);
            profileSelect = panel.querySelector('#ciclos-tm-profile');
            actionButton = panel.querySelector('#ciclos-tm-action');
            statusBox = panel.querySelector('#ciclos-tm-status');
            matchBox = panel.querySelector('#ciclos-tm-match');
            return;
        }

        const themes = {
            teresina: { a: '#0f766e', b: '#14b8a6', soft: '#f0fdfa', border: '#99f6e4', text: '#115e59', ring: 'rgba(20,184,166,.18)', glow: 'rgba(13,148,136,.55)' },
            palmas: { a: '#6d28d9', b: '#a855f7', soft: '#faf5ff', border: '#e9d5ff', text: '#6b21a8', ring: 'rgba(168,85,247,.18)', glow: 'rgba(124,58,237,.55)' }
        };
        const theme = themes[CONFIG.ecosystemKey] || themes.teresina;
        const name = CONFIG.ecosystemName;
        const id = `#${CONFIG.panelId}`;
        const icon = (paths, color = '#000') => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='${color}' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'>${paths}</svg>`)}")`;
        const icons = {
            info: icon("<circle cx='12' cy='12' r='9'/><path d='M12 11v5'/><path d='M12 8h.01'/>"),
            success: icon("<circle cx='12' cy='12' r='9'/><path d='m8 12 3 3 5-6'/>"),
            warning: icon("<path d='M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z'/><path d='M12 9v4'/><path d='M12 17h.01'/>"),
            error: icon("<circle cx='12' cy='12' r='9'/><path d='m15 9-6 6'/><path d='m9 9 6 6'/>"),
            match: icon("<path d='M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7'/><path d='M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7'/>"),
            chevron: icon("<path d='m6 9 6 6 6-6'/>", '#64748b')
        };

        const fontId = 'ciclos-font-plus-jakarta';
        if (!document.getElementById(fontId)) {
            const font = document.createElement('link');
            font.id = fontId;
            font.rel = 'stylesheet';
            font.href = 'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap';
            (document.head || document.documentElement).appendChild(font);
        }

        const style = document.createElement('style');
        style.id = `${CONFIG.panelId}-style`;
        style.textContent = `
            ${id}{position:fixed;right:20px;bottom:20px;z-index:2147483647;width:min(392px,calc(100vw - 28px));font-family:'Plus Jakarta Sans',system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;color:#0f172a;background:#fff;border:1px solid rgba(15,23,42,.08);border-radius:20px;overflow:hidden;box-shadow:0 1px 2px rgba(15,23,42,.06),0 24px 60px -12px rgba(15,23,42,.38);-webkit-font-smoothing:antialiased;animation:ciclos-in .42s cubic-bezier(.16,1,.3,1) both}
            ${id} *,${id} *::before,${id} *::after{box-sizing:border-box;font-family:inherit}
            ${id} .ciclos-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px 16px 16px 18px;color:#fff;background:radial-gradient(120% 160% at 0% 0%,${theme.a} 0%,rgba(11,16,32,0) 60%),radial-gradient(120% 160% at 100% 100%,${theme.b} 0%,rgba(11,16,32,0) 52%),#0b1020}
            ${id} .ciclos-brand{display:flex;align-items:center;gap:12px;min-width:0}
            ${id} .ciclos-logo{width:40px;height:40px;flex:none;display:grid;place-items:center;border-radius:12px;background:linear-gradient(135deg,rgba(255,255,255,.24),rgba(255,255,255,.06));border:1px solid rgba(255,255,255,.22);box-shadow:inset 0 1px 0 rgba(255,255,255,.25);font-size:14px;font-weight:800;letter-spacing:.2px}
            ${id} .ciclos-title{display:flex;align-items:center;flex-wrap:wrap;gap:6px;font-size:15px;font-weight:800;letter-spacing:.3px;line-height:1.2}
            ${id} .ciclos-title-light{font-weight:500;opacity:.72}
            ${id} .ciclos-version{padding:2px 7px;border-radius:999px;background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.18);font-size:10px;font-weight:600;letter-spacing:.2px}
            ${id} .ciclos-sub{display:flex;align-items:center;gap:6px;margin-top:3px;font-size:11.5px;font-weight:500;color:rgba(255,255,255,.72)}
            ${id} .ciclos-dot{width:7px;height:7px;flex:none;border-radius:50%;background:#34d399;animation:ciclos-pulse 2s infinite}
            ${id} .ciclos-close{width:32px;height:32px;flex:none;display:grid;place-items:center;margin:0;padding:0;border:1px solid rgba(255,255,255,.16);border-radius:10px;background:rgba(255,255,255,.08);color:#fff;cursor:pointer;box-shadow:none;transition:background .2s}
            ${id} .ciclos-close:hover{background:rgba(255,255,255,.2)}
            ${id} .ciclos-close svg{width:16px;height:16px;transition:transform .3s}
            ${id}.ciclos-min .ciclos-close svg{transform:rotate(180deg)}
            ${id} .ciclos-body{display:grid;gap:12px;padding:16px 18px 18px}
            ${id}.ciclos-min .ciclos-body{display:none}
            ${id} .ciclos-label{display:block;margin:0 0 -4px;font-size:11px;font-weight:700;letter-spacing:.8px;text-transform:uppercase;color:#64748b}
            ${id} select{-webkit-appearance:none;appearance:none;width:100%;height:46px;margin:0;padding:0 40px 0 14px;border:1.5px solid #e2e8f0;border-radius:13px;background:#fff ${icons.chevron} no-repeat right 14px center/16px;color:#0f172a;font-size:13.5px;font-weight:700;cursor:pointer;outline:none;transition:border-color .2s,box-shadow .2s}
            ${id} select:hover{border-color:#cbd5e1}
            ${id} select:focus{border-color:${theme.b};box-shadow:0 0 0 4px ${theme.ring}}
            ${id} select:disabled{background-color:#f8fafc;color:#94a3b8;cursor:not-allowed}
            ${id} #ciclos-tm-action{display:flex;align-items:center;justify-content:center;gap:9px;width:100%;height:46px;margin:0;padding:0 16px;border:0;border-radius:13px;background:linear-gradient(135deg,${theme.a},${theme.b});color:#fff;font-size:13.5px;font-weight:700;letter-spacing:.2px;cursor:pointer;box-shadow:0 10px 24px -8px ${theme.glow};transition:transform .15s,box-shadow .2s,filter .2s}
            ${id} #ciclos-tm-action:hover{transform:translateY(-1px);filter:brightness(1.07)}
            ${id} #ciclos-tm-action:active{transform:translateY(0)}
            ${id} #ciclos-tm-action:disabled{opacity:.8;cursor:wait;transform:none;filter:none}
            ${id} #ciclos-tm-action:disabled::before{content:'';width:15px;height:15px;flex:none;border:2px solid rgba(255,255,255,.4);border-top-color:#fff;border-radius:50%;animation:ciclos-spin .7s linear infinite}
            ${id} .ciclos-match{display:flex;align-items:flex-start;gap:9px;padding:10px 12px;border-radius:12px;border:1px dashed ${theme.border};background:${theme.soft};color:${theme.text};font-size:12px;font-weight:600;line-height:1.5}
            ${id} .ciclos-match::before{content:'';width:15px;height:15px;flex:none;margin-top:2px;background:currentColor;-webkit-mask:${icons.match} center/contain no-repeat;mask:${icons.match} center/contain no-repeat}
            ${id} .ciclos-status{--ciclos-ico:${icons.info};display:flex;align-items:flex-start;gap:10px;padding:11px 12px;border-radius:12px;border:1px solid #e2e8f0;background:#f8fafc;color:#475569;font-size:12.5px;font-weight:500;line-height:1.5}
            ${id} .ciclos-status::before{content:'';width:16px;height:16px;flex:none;margin-top:2px;background:currentColor;-webkit-mask:var(--ciclos-ico) center/contain no-repeat;mask:var(--ciclos-ico) center/contain no-repeat}
            ${id} .ciclos-status[data-kind="success"]{--ciclos-ico:${icons.success};background:#ecfdf5;border-color:#a7f3d0;color:#047857}
            ${id} .ciclos-status[data-kind="warning"]{--ciclos-ico:${icons.warning};background:#fffbeb;border-color:#fde68a;color:#92400e}
            ${id} .ciclos-status[data-kind="error"]{--ciclos-ico:${icons.error};background:#fff1f2;border-color:#fecdd3;color:#be123c}
            @keyframes ciclos-in{from{opacity:0;transform:translateY(16px) scale(.98)}to{opacity:1;transform:none}}
            @keyframes ciclos-pulse{0%{box-shadow:0 0 0 0 rgba(52,211,153,.6)}70%{box-shadow:0 0 0 7px rgba(52,211,153,0)}100%{box-shadow:0 0 0 0 rgba(52,211,153,0)}}
            @keyframes ciclos-spin{to{transform:rotate(360deg)}}
            @media (max-width:420px){${id}{right:14px;bottom:14px}}
            @media (prefers-reduced-motion:reduce){${id},${id} *,${id} *::before{animation:none!important;transition:none!important}}
        `;
        (document.head || document.documentElement).appendChild(style);

        panel = document.createElement('section');
        panel.id = CONFIG.panelId;
        panel.innerHTML = `
            <div class="ciclos-head">
                <div class="ciclos-brand">
                    <div class="ciclos-logo">${name.slice(0, 2)}</div>
                    <div>
                        <div class="ciclos-title">${name} <span class="ciclos-title-light">Atualização</span> <span class="ciclos-version">v2.0.8</span></div>
                        <div class="ciclos-sub"><span class="ciclos-dot"></span>Notas Perdidas → Nexus ${name}</div>
                    </div>
                </div>
                <button type="button" class="ciclos-close" title="Minimizar" aria-label="Minimizar"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg></button>
            </div>
            <div class="ciclos-body">
                <label class="ciclos-label" for="ciclos-tm-profile">Distribuidor • ${name}</label>
                <select id="ciclos-tm-profile"><option value="">Carregando distribuidores...</option></select>
                <button type="button" id="ciclos-tm-action">Filtrar e enviar dados</button>
                <div id="ciclos-tm-match" class="ciclos-match">Selecione um distribuidor de ${name}.</div>
                <div id="ciclos-tm-status" class="ciclos-status" data-kind="info">Carregando distribuidores de ${name}...</div>
            </div>
        `;
        (document.body || document.documentElement).appendChild(panel);

        profileSelect = panel.querySelector('#ciclos-tm-profile');
        actionButton = panel.querySelector('#ciclos-tm-action');
        statusBox = panel.querySelector('#ciclos-tm-status');
        matchBox = panel.querySelector('#ciclos-tm-match');

        const closeButton = panel.querySelector('.ciclos-close');
        closeButton.addEventListener('click', () => {
            const minimized = panel.classList.toggle('ciclos-min');
            closeButton.title = minimized ? 'Expandir' : 'Minimizar';
            closeButton.setAttribute('aria-label', closeButton.title);
        });
        profileSelect.addEventListener('change', previewMatch);
        actionButton.addEventListener('click', startFilterAndSend);
    }

    function extractDistributorNames(raw) {
        const names = toArray(raw).map(item => {
            if (typeof item === 'string' || typeof item === 'number') return String(item).trim();
            if (item && typeof item === 'object') {
                return String(item.name || item.nome || item.profile || item.value || '').trim();
            }
            return '';
        }).filter(Boolean);
        return [...new Set(names)].sort((a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' }));
    }

    function flattenIntegrationRequests(raw, prefix = '') {
        if (!raw || typeof raw !== 'object') return [];
        const output = [];
        Object.entries(raw).forEach(([key, value]) => {
            if (!value || typeof value !== 'object') return;
            const path = prefix ? `${prefix}/${key}` : key;
            const looksLikeRequest = Object.prototype.hasOwnProperty.call(value, 'requestId')
                || Object.prototype.hasOwnProperty.call(value, 'profile')
                || Object.prototype.hasOwnProperty.call(value, 'status');
            if (looksLikeRequest) output.push({ key: path, ...(value || {}) });
            else output.push(...flattenIntegrationRequests(value, path));
        });
        return output;
    }

    function localDistributorName(name) {
        const target = normalizePersonName(name);
        return availableProfiles.find(item => normalizePersonName(item) === target) || '';
    }

    function requestBelongsHere(request) {
        if (!request || request.status !== 'pending' || !request.profile || !isNotesRequest(request)) return false;
        const explicitKey = normalizeKey(request.ecosystemKey || request.workspaceKey || request.dataKey || '');
        if (explicitKey && explicitKey !== CONFIG.ecosystemKey) return false;
        return Boolean(localDistributorName(request.profile));
    }

    async function refreshContext(silent = false) {
        const [profilesRaw, requestsRaw] = await Promise.all([
            firebaseRequest('GET', `${CONFIG.mainDataPath}/profiles.json`),
            firebaseRequest('GET', `${CONFIG.integrationPath}/requests.json`)
        ]);

        availableProfiles = extractDistributorNames(profilesRaw);
        const requests = flattenIntegrationRequests(requestsRaw);
        scanCancelledRequests(requests.filter(request => (!request.ecosystemKey || normalizeKey(request.ecosystemKey) === CONFIG.ecosystemKey) && localDistributorName(request.profile)));
        const newestPending = requests
            .filter(requestBelongsHere)
            .sort((a, b) => Number(b.requestedAt || 0) - Number(a.requestedAt || 0))[0] || null;

        const oldSelected = profileSelect.value;
        profileSelect.innerHTML = '<option value="">Selecione o distribuidor...</option>';
        availableProfiles.forEach(profile => {
            const option = document.createElement('option');
            option.value = profile;
            option.textContent = profile;
            profileSelect.appendChild(option);
        });

        currentRequest = newestPending;
        if (newestPending) {
            const exactName = localDistributorName(newestPending.profile);
            if (exactName) profileSelect.value = exactName;
            setStatus(`Solicitação de TERESINA recebida para “${newestPending.profile}”. Clique para atender.`, 'warning');
            actionButton.textContent = 'Atender solicitação e enviar';
            panel.classList.remove('ciclos-min');
        } else if (oldSelected && localDistributorName(oldSelected)) {
            profileSelect.value = localDistributorName(oldSelected);
            if (!silent) setStatus(`TERESINA: selecione o distribuidor e clique para filtrar e enviar.`, 'info');
            actionButton.textContent = 'Filtrar e enviar dados';
        } else {
            if (!silent) {
                const qtd = availableProfiles.length;
                setStatus(`${qtd} distribuidor${qtd === 1 ? '' : 'es'} carregado${qtd === 1 ? '' : 's'} exclusivamente de TERESINA.`, qtd ? 'success' : 'warning');
            }
            actionButton.textContent = 'Filtrar e enviar dados';
        }

        previewMatch();
    }

    function previewMatch() {
        const profile = profileSelect?.value;
        if (!profile) {
            matchBox.textContent = 'Selecione um distribuidor de TERESINA.';
            return;
        }
        const match = findBestDistributor(profile);
        if (!match) {
            matchBox.textContent = `Ainda não encontrei um distribuidor parecido com “${profile}”.`;
            return;
        }
        matchBox.textContent = `Correspondência: ${match.text} (${Math.round(match.score * 100)}%)`;
    }

    async function startFilterAndSend() {
        if (isBusy) return;
        const profile = profileSelect.value;
        if (!profile) {
            setStatus('Selecione um distribuidor de TERESINA antes de continuar.', 'warning');
            return;
        }

        isBusy = true;
        lockPanel('Preparando os filtros da página...');

        try {
            setApexItem(CONFIG.distributorStatusItem, 'A');
            await wait(350);

            const match = await waitForDistributorMatch(profile, 8000);
            if (!match || match.score < 0.42) {
                throw new Error(`Não foi possível localizar um distribuidor compatível com “${profile}”.`);
            }

            setApexItem(CONFIG.distributorItem, match.value);
            setApexItem(CONFIG.noteTypeItem, CONFIG.noteTypeValue);
            setApexItem(CONFIG.reportTypeItem, CONFIG.reportTypeValue);

            const requestForProfile = currentRequest
                && normalizeText(currentRequest.profile) === normalizeText(profile)
                && (!currentRequest.ecosystemKey || normalizeKey(currentRequest.ecosystemKey) === CONFIG.ecosystemKey)
                ? currentRequest
                : null;

            const pendingCapture = {
                version: 3,
                profile,
                ecosystemKey: CONFIG.ecosystemKey,
                ecosystemName: CONFIG.ecosystemName,
                profileKey: requestForProfile?.profileKey || makeProfileKey(profile),
                requestKey: requestForProfile?.key || requestForProfile?.profileKey || makeProfileKey(profile),
                requestId: requestForProfile?.requestId || `manual-${Date.now()}`,
                requestedAt: Number(requestForProfile?.requestedAt || Date.now()),
                startedAt: Date.now(),
                matchedDistributor: match.text,
                distributorId: match.value
            };

            await guardActiveCapture(pendingCapture);
            GM_setValue(CONFIG.pendingStorageKey, pendingCapture);
            setStatus(`TERESINA → “${match.text}”. A página será filtrada agora.`, 'success');

            await wait(250);
            await guardActiveCapture(pendingCapture);
            const filterButton = document.getElementById(CONFIG.filterButtonId)
                || [...document.querySelectorAll('button')].find(button => normalizeText(button.textContent) === 'filtrar');
            if (filterButton) {
                filterButton.click();
                return;
            }
            if (window.apex?.submit) {
                window.apex.submit({ request: 'FITLRAR', validate: true });
                return;
            }
            throw new Error('O botão Filtrar não foi encontrado nesta página.');
        } catch (error) {
            if (error?.name === 'CiclosCancelled') {
                GM_deleteValue(CONFIG.pendingStorageKey);
                showCancellationNotice(error.cancelledRequest || currentRequest);
                return;
            }
            GM_deleteValue(CONFIG.pendingStorageKey);
            isBusy = false;
            unlockPanel();
            setStatus(error.message, 'error');
        }
    }

    async function resumeCapture(pendingCapture) {
        try {
            await guardActiveCapture(pendingCapture);
            setStatus(`Filtro concluído para “${pendingCapture.profile}”. Aguardando o Oracle APEX finalizar...`, 'warning');
            await waitForDocumentAndApexReady(CONFIG.reportReadyTimeoutMs);
            const collection = await collectAllReportRows();
            const payload = buildPayload(
                collection.rows, collection.headers, pendingCapture,
                collection.regionFooterCounts || {}, collection.regionFooterCountsByDistributor || {}
            );

            const countMismatches = Array.isArray(payload?.regionCountValidation?.mismatches)
                ? payload.regionCountValidation.mismatches
                : [];
            if (countMismatches.length) {
                const detail = countMismatches.slice(0, 5)
                    .map(item => `${item.nomeOriginal}: capturadas ${item.total}, Contagem ${item.contagemPagina}`)
                    .join(' | ');
                throw new Error(`A captura ficou incompleta em ${countMismatches.length} região(ões). ${detail}. Recarregue o relatório e tente novamente.`);
            }

            await guardActiveCapture(pendingCapture);
            setStatus(`Enviando ${payload.validRowCount} registros ao Firebase...`, 'warning');
            const firebaseSafePayload = encodeFirebaseObjectKeys(payload);
            await firebaseRequest(
                'PUT',
                `${CONFIG.integrationPath}/results/${pendingCapture.profileKey}.json`,
                firebaseSafePayload
            );

            if (pendingCapture.requestKey && !String(pendingCapture.requestId || '').startsWith('manual-')) {
                await finishRequestIfPending(pendingCapture, {
                        status: 'done',
                        ecosystemKey: CONFIG.ecosystemKey,
                        ecosystemName: CONFIG.ecosystemName,
                        completedAt: Date.now(),
                        resultCreatedAt: payload.createdAt,
                        matchedDistributor: pendingCapture.matchedDistributor,
                        validRowCount: payload.validRowCount,
                        totalAtrasadas: payload.totals.atrasadas,
                        totalEmDia: payload.totals.emDia
                });
            }

            GM_deleteValue(CONFIG.pendingStorageKey);
            setStatus(
                `Envio concluído: ${payload.validRowCount} notas próprias; ${payload.otherDistributorTotals.total} de outros distribuidores separadas.`,
                'success'
            );
            matchBox.textContent = `Dados enviados para ${pendingCapture.ecosystemName || CONFIG.ecosystemName} → “${pendingCapture.profile}”.`;
            actionButton.disabled = false;
            profileSelect.disabled = false;
            actionButton.textContent = 'Enviar novamente';
            isBusy = false;
            await refreshContext(true);
        } catch (error) {
            if (error?.name === 'CiclosCancelled') {
                GM_deleteValue(CONFIG.pendingStorageKey);
                showCancellationNotice(error.cancelledRequest || {requestId:pendingCapture.requestId, profile:pendingCapture.profile, type:'system'});
                return;
            }
            console.error('[CICLOS/TERESINA] Erro na captura:', error);
            GM_deleteValue(CONFIG.pendingStorageKey);
            setStatus(`Falha na captura: ${error.message}`, 'error');
            matchBox.textContent = 'Revise os filtros ou a estrutura das colunas do relatório.';
            actionButton.disabled = false;
            profileSelect.disabled = false;
            actionButton.textContent = 'Tentar novamente';
            isBusy = false;
        }
    }

    async function collectAllReportRows() {
        let region = await waitForReportRegion(CONFIG.reportReadyTimeoutMs);
        await waitForReportReady(region, CONFIG.reportReadyTimeoutMs);

        const allRows = [];
        const seen = new Set();
        const regionFooterCounts = {};
        // Contagem oficial isolada por proprietário e região. Nunca mesclar
        // "Cassio / Parnaíba" com "Priscila / Parnaíba".
        const regionFooterCountsByDistributor = {};
        let masterHeaders = [];
        let previousSignature = '';

        for (let page = 1; page <= CONFIG.maxPaginationPages; page++) {
            // O APEX pode reconstruir internamente a região após a paginação.
            region = findReportRegion() || region;
            await waitForReportReady(region, CONFIG.paginationTimeoutMs);

            const current = extractCurrentPage(region);
            if (!masterHeaders.length && current.headers.length) masterHeaders = current.headers;

            Object.entries(current.regionFooterCounts || {}).forEach(([key, item]) => {
                const count = Number(item?.count);
                if (!Number.isFinite(count) || count < 0) return;
                const previous = regionFooterCounts[key];
                // Se o APEX repetir o rodapé durante a paginação, mantém a maior contagem.
                if (!previous || count > Number(previous.count || 0)) {
                    regionFooterCounts[key] = {
                        nomeOriginal: String(item?.nomeOriginal || key || '').trim(),
                        count
                    };
                }
            });

            Object.entries(current.regionFooterCountsByDistributor || {}).forEach(([ownerKey, perRegion]) => {
                if (!regionFooterCountsByDistributor[ownerKey]) regionFooterCountsByDistributor[ownerKey] = {};
                Object.entries(perRegion || {}).forEach(([regionKey, item]) => {
                    const count = Number(item?.count);
                    if (!Number.isFinite(count) || count < 0) return;
                    const previous = regionFooterCountsByDistributor[ownerKey][regionKey];
                    if (!previous || count > Number(previous.count || 0)) {
                        regionFooterCountsByDistributor[ownerKey][regionKey] = {...item, count};
                    }
                });
            });

            current.rows.forEach(row => {
                const signature = JSON.stringify(row);
                if (!seen.has(signature)) {
                    seen.add(signature);
                    allRows.push(row);
                }
            });

            setStatus(`Capturando o relatório: página ${page}, ${allRows.length} registros encontrados...`, 'warning');

            const nextButton = findNextPaginationButton(region);
            if (!nextButton) break;

            const currentSignature = reportSignature(region);
            if (currentSignature && currentSignature === previousSignature) break;
            previousSignature = currentSignature;

            nextButton.click();
            const changed = await waitForReportChange(currentSignature, CONFIG.paginationTimeoutMs);
            if (!changed) {
                console.warn('[CICLOS/TERESINA] A paginação não alterou o relatório; a captura foi encerrada na página atual.');
                break;
            }
        }

        return { rows: allRows, headers: masterHeaders, regionFooterCounts, regionFooterCountsByDistributor };
    }

    async function waitForDocumentAndApexReady(timeoutMs) {
        const startedAt = Date.now();
        while (Date.now() - startedAt < timeoutMs) {
            const domReady = document.readyState === 'interactive' || document.readyState === 'complete';
            const apexReady = !window.apex || Boolean(window.apex.jQuery);
            if (domReady && apexReady) {
                // Pequena estabilização: o document-idle pode ocorrer antes dos últimos
                // componentes do Interactive Report terminarem a montagem.
                await wait(450);
                return;
            }
            await wait(200);
        }
        throw new Error('A página não terminou de inicializar dentro do tempo esperado.');
    }

    async function waitForReportRegion(timeoutMs) {
        const startedAt = Date.now();
        while (Date.now() - startedAt < timeoutMs) {
            const region = findReportRegion();
            if (region) return region;
            await wait(250);
        }
        throw new Error('A região do relatório “Notas Perdidas” não foi encontrada.');
    }

    function findReportRegion() {
        const candidates = [];
        const add = element => {
            if (element && !candidates.includes(element)) candidates.push(element);
        };

        // O relatório detalhado filtrado usa uma região diferente do relatório resumido.
        // A versão anterior priorizava apenas o ID do resumido e podia ler a região errada.
        add(document.getElementById(CONFIG.detailedRegionId));
        add(document.getElementById(`${CONFIG.detailedRegionId}_ir`));
        add(document.getElementById(CONFIG.summarizedRegionId));
        add(document.getElementById(`${CONFIG.summarizedRegionId}_ir`));
        document.querySelectorAll('[role="region"][aria-label*="Notas Perdidas"], [role="region"][aria-label*="notas perdidas"], .t-Region').forEach(add);
        document.querySelectorAll('.a-IRR').forEach(element => add(element.closest('.t-Region') || element));

        const scored = candidates
            .map(element => {
                const text = normalizeText([
                    element.getAttribute?.('aria-label'),
                    element.querySelector?.('.t-Region-title')?.textContent,
                    element.id
                ].filter(Boolean).join(' '));
                const hasIrr = Boolean(element.matches?.('.a-IRR, .a-IRR-container') || element.querySelector?.('.a-IRR, .a-IRR-container'));
                const hasReportContent = Boolean(findReportTable(element) || findVisibleNoData(element));
                let score = 0;
                if (text.includes('notas perdidas')) score += 8;
                if (text.includes('detalhad')) score += 8;
                if (hasIrr) score += 4;
                if (hasReportContent) score += 5;
                if (isElementVisible(element)) score += 6;
                if (element.id === CONFIG.detailedRegionId || element.id === `${CONFIG.detailedRegionId}_ir`) score += 15;
                if (element.id === CONFIG.summarizedRegionId || element.id === `${CONFIG.summarizedRegionId}_ir`) score += 2;
                return { element, score };
            })
            .filter(item => item.score >= 5)
            .sort((a, b) => b.score - a.score);

        return scored[0]?.element || null;
    }

    async function waitForReportReady(region, timeoutMs) {
        const startedAt = Date.now();
        let stableSince = 0;
        let lastSignature = '';

        while (Date.now() - startedAt < timeoutMs) {
            const currentRegion = findReportRegion() || region;
            const table = findReportTable(currentRegion);
            const noData = findVisibleNoData(currentRegion);
            const busy = hasVisibleProcessing(currentRegion);
            const signature = reportSignature(currentRegion);
            const hasUsableResult = Boolean(table || noData);

            if (hasUsableResult) {
                if (signature !== lastSignature) {
                    lastSignature = signature;
                    stableSince = Date.now();
                } else if (!stableSince) {
                    stableSince = Date.now();
                }

                const stableFor = Date.now() - stableSince;
                // Normalmente aguardamos o indicador desaparecer. Se algum plugin do
                // APEX deixar um spinner preso na tela, uma tabela estável por 4s já
                // é considerada segura para leitura e o processo não fica travado.
                if (stableFor >= CONFIG.reportStableMs && (!busy || stableFor >= 4000)) return;
            } else {
                stableSince = 0;
                lastSignature = signature;
            }

            await wait(250);
        }

        const diagnosticRegion = findReportRegion() || region;
        const diagnostic = [
            `região=${diagnosticRegion ? 'encontrada' : 'não encontrada'}`,
            `tabela=${findReportTable(diagnosticRegion) ? 'sim' : 'não'}`,
            `mensagem=${findVisibleNoData(diagnosticRegion) ? 'sim' : 'não'}`,
            `processando=${hasVisibleProcessing(diagnosticRegion) ? 'sim' : 'não'}`
        ].join(', ');
        throw new Error(`O relatório não ficou pronto para leitura (${diagnostic}).`);
    }

    function findReportTable(region) {
        if (!region) return null;
        const preferred = [
            ...region.querySelectorAll('.a-IRR-reportView table.a-IRR-table, .a-IRR-reportView table, table.a-IRR-table')
        ];
        const candidates = preferred.length ? preferred : [...region.querySelectorAll('table')];
        return candidates.find(table => {
            const hasHeaders = Boolean(table.querySelector('tr th'));
            const hasRows = Boolean(table.querySelector('tr'));
            return hasHeaders && hasRows && isElementVisible(table);
        }) || candidates.find(table => table.querySelector('tr th') && table.querySelector('tr')) || null;
    }

    function findVisibleNoData(region) {
        if (!region) return null;
        const selectors = [
            '.a-IRR-noDataMsg',
            '.a-IRR-noDataMsg-text',
            '.nodatafound',
            '.t-Alert--defaultIcons.t-Alert--warning',
            '[role="region"][aria-label="Mensagem"]'
        ];
        const candidates = [...region.querySelectorAll(selectors.join(','))];
        return candidates.find(element => {
            const text = normalizeText(element.textContent);
            return isElementVisible(element) && /nenhum|nenhuma|nao encontr|sem dados|no data/.test(text);
        }) || null;
    }

    function hasVisibleProcessing(region) {
        const selectors = [
            '.u-Processing',
            '.a-LoadingSpinner',
            '.apex-item-option--loading',
            '.a-IRR-busyIndicator',
            '.a-IRR-loading',
            '.a-GV-w-scroll .u-Processing',
            '[aria-busy="true"]'
        ];
        const roots = [document, region].filter(Boolean);
        for (const root of roots) {
            for (const element of root.querySelectorAll(selectors.join(','))) {
                if (isElementVisible(element)) return true;
            }
        }
        return false;
    }

    function isElementVisible(element) {
        if (!element || !element.isConnected) return false;
        if (element.hidden || element.getAttribute?.('aria-hidden') === 'true') return false;
        const style = window.getComputedStyle(element);
        if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
    }

    function extractCurrentPage(region) {
        const table = findReportTable(region);
        if (!table) return { headers: [], rows: [], regionFooterCounts: {}, regionFooterCountsByDistributor: {} };

        const tableRows = [...table.querySelectorAll('tr')];

        // No HTML real do APEX não existe <thead>. O primeiro <tr> é o cabeçalho
        // agrupado "Distribuidor: ..., Região: ..." e o segundo contém as 19 colunas.
        const columnHeaderRow = tableRows
            .map(tr => ({
                tr,
                ths: [...tr.children].filter(cell => cell.tagName === 'TH')
            }))
            .filter(item => item.ths.length > 1)
            .sort((a, b) => {
                const score = cells => cells.reduce((total, th) => total
                    + (th.id ? 2 : 0)
                    + (th.querySelector('.a-IRR-headerLink') ? 3 : 0)
                    + (th.querySelector('[data-column]') ? 1 : 0), 0);
                return score(b.ths) - score(a.ths) || b.ths.length - a.ths.length;
            })[0] || null;

        const headerCells = columnHeaderRow?.ths || [];
        const headerById = new Map();
        const headers = headerCells.map((th, index) => {
            const label = cleanCellText(th) || `coluna_${index + 1}`;
            if (th.id) headerById.set(th.id, label);
            return label;
        });

        const rows = [];
        const regionFooterCounts = {};
        const regionFooterCountsByDistributor = {};
        let controlDistributor = '';
        let controlRegion = '';

        tableRows.forEach(tr => {
            if (columnHeaderRow && tr === columnHeaderRow.tr) return;

            const cells = [...tr.children].filter(cell => cell.tagName === 'TH' || cell.tagName === 'TD');
            if (!cells.length) return;

            const rowText = cleanCellText(tr);
            const colspan = Number(cells[0].getAttribute('colspan') || 1);
            const isControlBreak = tr.classList.contains('a-IRR-controlBreak')
                || String(tr.className || '').includes('controlBreak')
                || (cells.length === 1 && colspan > 1);

            if (isControlBreak) {
                const group = parseApexControlBreak(rowText);
                // APEX 26.2 pode emitir os níveis do agrupamento em linhas separadas:
                // "Distribuidor: Nome" e, na linha seguinte, "Região: Cidade".
                // A linha de Região NÃO pode apagar o proprietário já identificado.
                if (group.distributor) {
                    controlDistributor = group.distributor;
                    controlRegion = '';
                }
                if (group.region) {
                    controlRegion = group.region;
                }
                // Um controle desconhecido não deve herdar silenciosamente o dono anterior.
                if (!group.distributor && !group.region) {
                    controlDistributor = '';
                    controlRegion = '';
                }
                return;
            }

            // Linhas de dados do relatório possuem TD. Isso impede que cabeçalhos
            // auxiliares do APEX sejam interpretados como notas.
            const dataCells = cells.filter(cell => cell.tagName === 'TD');
            if (!dataCells.length) return;
            // O APEX adiciona uma linha de totalização após cada Região. Ela não é uma nota,
            // porém a célula "Contagem" é a fonte oficial para validar se capturamos TODAS
            // as notas daquela Região.
            if (dataCells.some(cell => cell.classList.contains('a-IRR-aggregate'))) {
                const countCell = dataCells.find(cell => {
                    const typeText = normalizeText(cleanCellText(cell.querySelector('.a-IRR-aggregate-type') || cell));
                    return typeText.includes('contagem');
                });
                if (controlRegion && countCell) {
                    const valueText = cleanCellText(countCell.querySelector('.a-IRR-aggregate-value') || countCell);
                    const count = parseInteger(valueText);
                    if (Number.isFinite(count) && count >= 0) {
                        const regionKey = normalizeKey(controlRegion) || 'sem_regiao';
                        regionFooterCounts[regionKey] = { nomeOriginal: controlRegion, count };
                        const ownerKey = normalizePersonName(controlDistributor) || 'sem_distribuidor';
                        if (!regionFooterCountsByDistributor[ownerKey]) regionFooterCountsByDistributor[ownerKey] = {};
                        // O APEX pode exibir "Parnaiba-PI" e "Parnaíba-PI" como dois
                        // blocos oficiais distintos. Preserva ambos até a soma final,
                        // e só depois os consolida no setor sem acentos.
                        const sourceRegionKey = String(controlRegion).toLocaleLowerCase().replace(/\s+/g, ' ').trim();
                        regionFooterCountsByDistributor[ownerKey][sourceRegionKey] = {
                            nomeOriginal: controlRegion, regionKey, distribuidor: controlDistributor, count
                        };
                    }
                }
                return;
            }

            const row = {};
            dataCells.forEach((cell, index) => {
                let key = '';
                const headersAttr = cell.getAttribute('headers');
                if (headersAttr) {
                    for (const id of headersAttr.split(/\s+/)) {
                        if (headerById.has(id)) {
                            key = headerById.get(id);
                            break;
                        }
                    }
                }
                if (!key) key = headers[index] || `coluna_${index + 1}`;
                row[key] = cleanCellText(cell);
            });

            if (controlDistributor) row.__controlDistributor = controlDistributor;
            if (controlRegion) row.__controlRegion = controlRegion;
            if (rowText) row.__sourceRowText = rowText;

            const meaningfulValues = Object.entries(row)
                .filter(([key]) => !key.startsWith('__'))
                .map(([, value]) => value)
                .filter(Boolean);
            if (meaningfulValues.length) rows.push(row);
        });

        return { headers, rows, regionFooterCounts, regionFooterCountsByDistributor };
    }

    function parseApexControlBreak(text) {
        const source = String(text || '').replace(/\s+/g, ' ').trim();
        const distributorMatch = source.match(/(?:^|[,;]\s*)distribuidor\s*:\s*(.*?)(?=\s*[,;]\s*regi(?:ã|a)o\s*:|$)/i);
        const regionMatch = source.match(/(?:^|[,;]\s*)regi(?:ã|a)o\s*:\s*(.*?)(?=\s*[,;]\s*[A-Za-zÀ-ÿ][^:]{0,40}\s*:|$)/i);

        return {
            distributor: String(distributorMatch?.[1] || '').trim(),
            region: String(regionMatch?.[1] || '').trim()
        };
    }

    function findNextPaginationButton(region) {
        const candidates = [...region.querySelectorAll('.a-IRR-pagination button, .a-IRR-pagination a, button.a-IRR-button--pagination, a.a-IRR-button--pagination')];
        const enabled = candidates.filter(element => {
            const disabled = element.disabled
                || element.getAttribute('aria-disabled') === 'true'
                || element.classList.contains('is-disabled')
                || element.closest('li')?.classList.contains('is-disabled');
            return !disabled && isElementVisible(element);
        });

        return enabled.find(element => {
            const label = normalizeText([
                element.getAttribute('aria-label'),
                element.getAttribute('title'),
                element.textContent
            ].filter(Boolean).join(' '));
            return /proxim|seguinte|next/.test(label)
                || Boolean(element.querySelector('.icon-right-chevron, .icon-next, .fa-chevron-right, .fa-angle-right'));
        }) || null;
    }

    async function waitForReportChange(oldSignature, timeoutMs) {
        const startedAt = Date.now();
        let sawBusy = false;
        while (Date.now() - startedAt < timeoutMs) {
            await wait(250);
            const region = findReportRegion();
            const busy = hasVisibleProcessing(region);
            if (busy) sawBusy = true;
            const signature = reportSignature(region);
            if (signature && signature !== oldSignature) {
                await wait(CONFIG.reportStableMs);
                // Mesmo que um indicador visual fique preso, a mudança real da tabela
                // confirma que a paginação terminou.
                return true;
            }
            // Alguns relatórios atualizam tão rápido que o indicador não chega a aparecer.
            if (!busy && sawBusy && signature) return signature !== oldSignature;
        }
        return false;
    }

    function reportSignature(region) {
        if (!region) return '';
        const table = findReportTable(region);
        if (!table) return cleanCellText(findVisibleNoData(region) || '');
        const rows = [...table.querySelectorAll('tr')];
        const pagination = cleanCellText(region.querySelector('.a-IRR-pagination, .a-IRR-pagination-label') || '');
        return `${pagination}|${rows.length}|${cleanCellText(rows[0] || '')}|${cleanCellText(rows.at(-1) || '')}`;
    }

    function buildPayload(rows, fallbackHeaders, pendingCapture, regionFooterCounts = {}, regionFooterCountsByDistributor = {}) {
        // O ID do filtro APEX foi gravado ao solicitar a captura; sua seleção
        // não pode ter mudado enquanto o relatório era carregado.
        const currentFilter = document.getElementById(CONFIG.distributorItem);
        if (currentFilter && currentFilter.value && pendingCapture.distributorId &&
            String(currentFilter.value) !== String(pendingCapture.distributorId)) {
            throw new Error('O distribuidor filtrado no APEX mudou durante a captura. Envio bloqueado por segurança.');
        }
        const selectedOwner = normalizePersonName(pendingCapture.matchedDistributor || pendingCapture.profile);
        if (!selectedOwner) throw new Error('Não foi possível identificar o proprietário selecionado para validar os cabeçalhos.');
        const ownershipRule = 'apex-control-break-level-aware-v2';
        const apexLayout = 'oracle-apex-26.2-separated-control-break-rows';
        const selectedFooterGroups = regionFooterCountsByDistributor[selectedOwner] || {};
        const selectedFooterCounts = {};
        Object.entries(selectedFooterGroups).forEach(([sourceKey, item]) => {
            const regionKey = item?.regionKey || normalizeKey(item?.nomeOriginal || sourceKey);
            if (!regionKey) return;
            if (!selectedFooterCounts[regionKey]) {
                selectedFooterCounts[regionKey] = { nomeOriginal: item.nomeOriginal || sourceKey, count: 0 };
            }
            selectedFooterCounts[regionKey].count += Number(item.count || 0);
        });
        const actualFooterCounts = Object.keys(regionFooterCountsByDistributor).length
            ? selectedFooterCounts : regionFooterCounts;
        const allHeaders = [...new Set([
            ...fallbackHeaders,
            ...rows.flatMap(row => Object.keys(row).filter(key => !key.startsWith('__')))
        ])];

        const fields = detectFields(allHeaders);
        if (!rows.length) {
            return {
                version: 8,
                firebaseKeyEncoding: FIREBASE_KEY_ENCODING,
                weekGrouping: 'collection',
                lateCarryRule: 'region-qtd-remarcada-v2-file-rule',
                regionCountRule: 'apex-footer-owner-scoped-v1',
                ownershipRule,
                apexLayout,
                ownershipValidation: { selectedDistributor: pendingCapture.matchedDistributor || pendingCapture.profile, ownRows: 0, otherRows: 0, unknownRows: 0 },
                otherDistributors: {}, otherDistributorRows: [], otherDistributorTotals: {total:0, atrasadas:0, emDia:0},
                source: 'tampermonkey-notas-perdidas',
                requestId: pendingCapture.requestId,
                requestedAt: pendingCapture.requestedAt,
                createdAt: Date.now(),
                profile: pendingCapture.profile,
                profileKey: pendingCapture.profileKey,
                ecosystemKey: pendingCapture.ecosystemKey || CONFIG.ecosystemKey,
                ecosystemName: pendingCapture.ecosystemName || CONFIG.ecosystemName,
                matchedDistributor: pendingCapture.matchedDistributor,
                distributorId: pendingCapture.distributorId,
                noteType: CONFIG.noteTypeValue,
                reportType: CONFIG.reportTypeValue,
                rawRowCount: 0,
                validRowCount: 0,
                totals: { atrasadas: 0, emDia: 0, total: 0 },
                regions: {},
                regionsByWeek: {},
                regionsByCollectionWeek: {},
                regionsByDistributionWeek: {},
                regionsByReferenceWeek: {},
                regionsByReferenceWeekFull: {},
                atrasadasByRegion: {},
                regionFooterCounts: actualFooterCounts,
                regionFooterCountsByDistributor,
                regionTotals: {},
                regionCountValidation: { checked: 0, mismatches: [] },
                totalsByWeek: {},
                totalsByCollectionWeek: {},
                totalsByDistributionWeek: {},
                totalsByReferenceWeek: {},
                clientsByCity: {},
                rows: [],
                headersDetected: allHeaders,
                fieldMapping: fields,
                noData: true,
                pageUrl: location.href
            };
        }
        const hasGroupedRegion = rows.some(row => String(row.__controlRegion || '').trim());
        if (!fields.city || !fields.qtdRemarcada || (!fields.region && !hasGroupedRegion)) {
            const regionDiagnostic = hasGroupedRegion
                ? 'Região localizada no cabeçalho agrupado do APEX'
                : 'Região não localizada nem nas colunas nem no cabeçalho agrupado';
            throw new Error(
                `Estrutura necessária não encontrada. Esperado: Cidade, Qtd Remarcada e Região (coluna ou grupo). `
                + `${regionDiagnostic}. Colunas detectadas: ${allHeaders.join(', ') || 'nenhuma coluna'}.`
            );
        }

        const regions = {};
        // v2.0.3: atraso é vínculo da REGIÃO, não da semana corrente.
        // Qualquer linha com Qtd Remarcada > 0 permanece como atrasada do setor/região
        // mesmo quando a coluna Cobrança é remarcada para outra semana.
        const atrasadasByRegion = {};
        const regionsByCollectionWeek = {};
        const regionsByDistributionWeek = {};
        // Referência histórica = Semana Distribuição + 6 semanas.
        // V2.0.2: mantida somente para auditoria/compatibilidade; NÃO define a semana no Nexus.
        const regionsByReferenceWeek = {};
        const regionsByReferenceWeekFull = {};
        const totalsByCollectionWeek = {};
        const totalsByDistributionWeek = {};
        const totalsByReferenceWeek = {};
        const clientsByCity = {};
        const canonicalRows = [];
        const otherDistributors = {};
        const otherDistributorRows = [];
        const unknownOwners = new Map();
        let otherAtrasadas = 0, otherEmDia = 0;
        let totalAtrasadas = 0;
        let totalEmDia = 0;

        rows.forEach(row => {
            const regionOriginal = valueOf(row, fields.region) || String(row.__controlRegion || '').trim();
            const city = valueOf(row, fields.city);
            if (!regionOriginal || !city) return;

            const qtdRemarcada = parseInteger(valueOf(row, fields.qtdRemarcada));
            // "Distribuidor Atende" é uma coluna de atendimento, NÃO a
            // propriedade da nota. Prioridade absoluta ao cabeçalho agrupado.
            const distributor = String(row.__controlDistributor || valueOf(row, fields.distributor) || '').trim();
            const ownerKey = normalizePersonName(distributor);
            const clientName = valueOf(row, fields.client) || '—';
            const cpf = valueOf(row, fields.cpf) || '—';
            const saldo = valueOf(row, fields.saldo) || '—';

            const regionKey = normalizeKey(regionOriginal) || 'sem_regiao';
            const noteNumber = valueOf(row, fields.noteNumber) || '—';
            const distributionWeek = valueOf(row, fields.distributionWeek) || '—';
            const collectionWeek = valueOf(row, fields.collectionWeek) || '—';
            const distributionWeekInfo = parseWeekIdentity(distributionWeek);
            const collectionWeekInfo = parseWeekIdentity(collectionWeek);
            const distributionWeekNumber = distributionWeekInfo.week;
            const collectionWeekNumber = collectionWeekInfo.week;
            // Auditoria: a cobrança original acontece 6 semanas após a distribuição.
            // Para notas remarcadas, a Semana Cobrança é a semana atual e continua autoritativa.
            const referenceWeekInfo = distributionWeekInfo.week > 0
                ? addWeeks52(distributionWeekInfo, 6)
                : collectionWeekInfo;
            const referenceWeekNumber = referenceWeekInfo.week;
            const referenceWeekYear = referenceWeekInfo.year;
            const referenceWeekLabel = referenceWeekNumber > 0
                ? `${String(referenceWeekNumber).padStart(2, '0')}${referenceWeekYear ? '/' + referenceWeekYear : ''}`
                : '—';
            const statusCiclo = qtdRemarcada > 0 ? 'atrasadas' : 'emdia';

            // Separação obrigatória antes de SOMAR, validar contagens ou montar
            // clientsByCity. Notas de terceiros nunca alteram o total do selecionado.
            if (!ownerKey || ownerKey !== selectedOwner) {
                if (!ownerKey) unknownOwners.set(regionOriginal, (unknownOwners.get(regionOriginal) || 0) + 1);
                const otherName = distributor || 'PROPRIETÁRIO NÃO IDENTIFICADO';
                if (!otherDistributors[otherName]) otherDistributors[otherName] = {};
                if (!otherDistributors[otherName][regionKey]) {
                    otherDistributors[otherName][regionKey] = {
                        nomeOriginal: regionOriginal, atrasadas: {}, emDia: {}
                    };
                }
                const bucket = qtdRemarcada > 0
                    ? otherDistributors[otherName][regionKey].atrasadas
                    : otherDistributors[otherName][regionKey].emDia;
                bucket[city] = (bucket[city] || 0) + 1;
                if (qtdRemarcada > 0) otherAtrasadas++; else otherEmDia++;
                otherDistributorRows.push({
                    distribuidor: otherName, regiao: regionOriginal, cidade: city,
                    qtdRemarcada, statusCiclo, cliente: clientName, cpf, saldo,
                    nrNota: noteNumber, distribuicao: distributionWeek,
                    cobranca: collectionWeek, situacao: valueOf(row, fields.situation) || '—'
                });
                return;
            }

            // Agregado geral mantido para compatibilidade com versões anteriores do Nexus.
            if (!regions[regionKey]) {
                regions[regionKey] = { nomeOriginal: regionOriginal, atrasadas: {}, emDia: {} };
            }
            const aggregateBucket = qtdRemarcada > 0 ? regions[regionKey].atrasadas : regions[regionKey].emDia;
            aggregateBucket[city] = (aggregateBucket[city] || 0) + 1;

            if (qtdRemarcada > 0) {
                if (!atrasadasByRegion[regionKey]) {
                    atrasadasByRegion[regionKey] = { nomeOriginal: regionOriginal, atrasadas: {} };
                }
                atrasadasByRegion[regionKey].atrasadas[city] =
                    (atrasadasByRegion[regionKey].atrasadas[city] || 0) + 1;
            }

            // V1.9: mantém os dois calendários separados.
            // O Detalhamento do Nexus usa Semana Cobrança; Semana Distribuição fica disponível
            // para auditoria/compatibilidade e para a regra de defasagem de 6 semanas.
            if (collectionWeekNumber > 0) {
                const weekKey = String(collectionWeekNumber);
                if (!regionsByCollectionWeek[weekKey]) regionsByCollectionWeek[weekKey] = {};
                if (!regionsByCollectionWeek[weekKey][regionKey]) {
                    regionsByCollectionWeek[weekKey][regionKey] = { nomeOriginal: regionOriginal, atrasadas: {}, emDia: {} };
                }
                const weekBucket = qtdRemarcada > 0
                    ? regionsByCollectionWeek[weekKey][regionKey].atrasadas
                    : regionsByCollectionWeek[weekKey][regionKey].emDia;
                weekBucket[city] = (weekBucket[city] || 0) + 1;

                if (!totalsByCollectionWeek[weekKey]) totalsByCollectionWeek[weekKey] = { atrasadas: 0, emDia: 0, total: 0 };
                if (qtdRemarcada > 0) totalsByCollectionWeek[weekKey].atrasadas++;
                else totalsByCollectionWeek[weekKey].emDia++;
                totalsByCollectionWeek[weekKey].total++;
            }

            if (referenceWeekNumber > 0) {
                const weekKey = String(referenceWeekNumber);
                if (!regionsByReferenceWeek[weekKey]) regionsByReferenceWeek[weekKey] = {};
                if (!regionsByReferenceWeek[weekKey][regionKey]) {
                    regionsByReferenceWeek[weekKey][regionKey] = { nomeOriginal: regionOriginal, atrasadas: {}, emDia: {} };
                }
                const referenceBucket = qtdRemarcada > 0
                    ? regionsByReferenceWeek[weekKey][regionKey].atrasadas
                    : regionsByReferenceWeek[weekKey][regionKey].emDia;
                referenceBucket[city] = (referenceBucket[city] || 0) + 1;

                if (!totalsByReferenceWeek[weekKey]) totalsByReferenceWeek[weekKey] = { atrasadas: 0, emDia: 0, total: 0 };
                if (qtdRemarcada > 0) totalsByReferenceWeek[weekKey].atrasadas++;
                else totalsByReferenceWeek[weekKey].emDia++;
                totalsByReferenceWeek[weekKey].total++;

                if (referenceWeekYear) {
                    const fullKey = `${referenceWeekNumber}/${referenceWeekYear}`;
                    if (!regionsByReferenceWeekFull[fullKey]) regionsByReferenceWeekFull[fullKey] = {};
                    if (!regionsByReferenceWeekFull[fullKey][regionKey]) {
                        regionsByReferenceWeekFull[fullKey][regionKey] = { nomeOriginal: regionOriginal, atrasadas: {}, emDia: {} };
                    }
                    const fullBucket = qtdRemarcada > 0
                        ? regionsByReferenceWeekFull[fullKey][regionKey].atrasadas
                        : regionsByReferenceWeekFull[fullKey][regionKey].emDia;
                    fullBucket[city] = (fullBucket[city] || 0) + 1;
                }
            }

            if (distributionWeekNumber > 0) {
                const weekKey = String(distributionWeekNumber);
                if (!regionsByDistributionWeek[weekKey]) regionsByDistributionWeek[weekKey] = {};
                if (!regionsByDistributionWeek[weekKey][regionKey]) {
                    regionsByDistributionWeek[weekKey][regionKey] = { nomeOriginal: regionOriginal, atrasadas: {}, emDia: {} };
                }
                const weekBucket = qtdRemarcada > 0
                    ? regionsByDistributionWeek[weekKey][regionKey].atrasadas
                    : regionsByDistributionWeek[weekKey][regionKey].emDia;
                weekBucket[city] = (weekBucket[city] || 0) + 1;

                if (!totalsByDistributionWeek[weekKey]) totalsByDistributionWeek[weekKey] = { atrasadas: 0, emDia: 0, total: 0 };
                if (qtdRemarcada > 0) totalsByDistributionWeek[weekKey].atrasadas++;
                else totalsByDistributionWeek[weekKey].emDia++;
                totalsByDistributionWeek[weekKey].total++;
            }

            if (qtdRemarcada > 0) totalAtrasadas++;
            else totalEmDia++;

            const cityKey = normalizeText(city);
            if (!clientsByCity[cityKey]) clientsByCity[cityKey] = [];
            const situation = valueOf(row, fields.situation) || '—';
            const address = valueOf(row, fields.address) || '—';
            const phones = valueOf(row, fields.phones) || '—';
            const distributorAttends = valueOf(row, fields.distributorAttends) || '—';

            clientsByCity[cityKey].push({
                nome: clientName,
                cpf,
                saldo,
                regiao: regionOriginal,
                cidade: city,
                qtdRemarcada,
                statusCiclo,
                nrNota: noteNumber,
                distribuicao: distributionWeek,
                semanaDistribuicaoNumero: distributionWeekNumber,
                cobranca: collectionWeek,
                semanaCobrancaNumero: collectionWeekNumber,
                semanaReferencia: referenceWeekLabel,
                semanaReferenciaNumero: referenceWeekNumber,
                semanaReferenciaAno: referenceWeekYear || 0,
                situacao: situation,
                endereco: address,
                telefones: phones,
                distribuidorAtende: distributorAttends
            });

            canonicalRows.push({
                distribuidor: distributor,
                regiao: regionOriginal,
                cidade: city,
                qtdRemarcada,
                statusCiclo,
                cliente: clientName,
                cpf,
                saldo,
                nrNota: noteNumber,
                distribuicao: distributionWeek,
                semanaDistribuicaoNumero: distributionWeekNumber,
                cobranca: collectionWeek,
                semanaCobrancaNumero: collectionWeekNumber,
                semanaReferencia: referenceWeekLabel,
                semanaReferenciaNumero: referenceWeekNumber,
                semanaReferenciaAno: referenceWeekYear || 0,
                situacao: situation,
                endereco: address,
                telefones: phones,
                distribuidorAtende: distributorAttends
            });
        });

        if (rows.length && !canonicalRows.length && otherDistributorRows.length) {
            throw new Error('O relatório não contém notas do distribuidor selecionado. Verifique o filtro APEX antes de enviar.');
        }
        if (unknownOwners.size) {
            throw new Error('Foram encontradas notas sem distribuidor identificável no cabeçalho. Envio bloqueado: ' +
                [...unknownOwners.entries()].map(([reg, n]) => `${reg} (${n})`).slice(0, 4).join(', '));
        }
        if (rows.length !== canonicalRows.length + otherDistributorRows.length) {
            throw new Error('Há linhas sem classificação completa. Confirme Cidade, Região e Distribuidor no relatório APEX.');
        }

        // Cabeçalhos agrupados com rodapé oficial: todas as regiões próprias
        // precisam ter Contagem APEX antes de permitir a aplicação no Nexus.
        if (Object.keys(regionFooterCountsByDistributor).length) {
            const missingFooters = Object.keys(regions).filter(key => !actualFooterCounts[key]);
            if (missingFooters.length) {
                throw new Error('Contagem do APEX ausente em setores do distribuidor selecionado: ' +
                    missingFooters.map(key => regions[key]?.nomeOriginal || key).join(', ') +
                    '. A captura pode estar incompleta; reabra o relatório e repita.');
            }
        }

        // V2.0.4: a mesma classificação da importação por arquivo deve fechar exatamente
        // com a Contagem exibida no rodapé de cada Região no relatório APEX.
        const regionTotals = {};
        const regionCountMismatches = [];
        Object.entries(regions).forEach(([regionKey, region]) => {
            const sum = bucket => Object.values(bucket || {}).reduce((total, qty) => total + Number(qty || 0), 0);
            const atrasadas = sum(region?.atrasadas);
            const emDia = sum(region?.emDia);
            const total = atrasadas + emDia;
            const footer = actualFooterCounts?.[regionKey];
            const pageCount = footer && Number.isFinite(Number(footer.count)) ? Number(footer.count) : null;
            const matches = pageCount === null ? true : total === pageCount;
            regionTotals[regionKey] = {
                nomeOriginal: String(region?.nomeOriginal || footer?.nomeOriginal || regionKey || '').trim(),
                atrasadas,
                emDia,
                total,
                contagemPagina: pageCount,
                confere: matches
            };
            if (!matches) {
                regionCountMismatches.push({
                    regionKey,
                    nomeOriginal: regionTotals[regionKey].nomeOriginal,
                    atrasadas,
                    emDia,
                    total,
                    contagemPagina: pageCount
                });
            }
        });

        // V2.0.4: preserva os calendários brutos para auditoria, mas o Nexus aplica
        // a Região completa (igual à importação por arquivo).
        // O Nexus combina: Em Dia = Semana Cobrança confirmada; Atrasadas = mesma Região
        // com Qtd Remarcada > 0, mesmo se a Cobrança foi movida para outra semana.
        // Isso evita perder atrasadas quando a região avança +6 semanas no ciclo.
        const regionsByWeek = Object.keys(regionsByCollectionWeek).length
            ? regionsByCollectionWeek
            : regionsByDistributionWeek;
        const totalsByWeek = Object.keys(totalsByCollectionWeek).length
            ? totalsByCollectionWeek
            : totalsByDistributionWeek;

        return {
            version: 8,
            firebaseKeyEncoding: FIREBASE_KEY_ENCODING,
            weekGrouping: Object.keys(regionsByCollectionWeek).length ? 'collection' : 'distribution',
            lateCarryRule: 'region-qtd-remarcada-v2-file-rule',
            regionCountRule: 'apex-footer-owner-scoped-v1',
            ownershipRule,
            apexLayout,
            ownershipValidation: {
                selectedDistributor: pendingCapture.matchedDistributor || pendingCapture.profile,
                ownRows: canonicalRows.length,
                otherRows: otherDistributorRows.length,
                unknownRows: [...unknownOwners.values()].reduce((a, b) => a + b, 0),
                totalClassified: canonicalRows.length + otherDistributorRows.length
            },
            otherDistributors, otherDistributorRows,
            otherDistributorTotals: { atrasadas: otherAtrasadas, emDia: otherEmDia, total: otherAtrasadas + otherEmDia },
            source: 'tampermonkey-notas-perdidas',
            requestId: pendingCapture.requestId,
            requestedAt: pendingCapture.requestedAt,
            createdAt: Date.now(),
            profile: pendingCapture.profile,
            profileKey: pendingCapture.profileKey,
            ecosystemKey: pendingCapture.ecosystemKey || CONFIG.ecosystemKey,
            ecosystemName: pendingCapture.ecosystemName || CONFIG.ecosystemName,
            matchedDistributor: pendingCapture.matchedDistributor,
            distributorId: pendingCapture.distributorId,
            noteType: CONFIG.noteTypeValue,
            reportType: CONFIG.reportTypeValue,
            rawRowCount: rows.length,
            validRowCount: canonicalRows.length,
            totals: { atrasadas: totalAtrasadas, emDia: totalEmDia, total: totalAtrasadas + totalEmDia },
            regions,
            regionsByWeek,
            regionsByCollectionWeek,
            regionsByDistributionWeek,
            regionsByReferenceWeek,
            regionsByReferenceWeekFull,
            atrasadasByRegion,
            regionFooterCounts: actualFooterCounts,
            regionFooterCountsByDistributor,
            regionTotals,
            regionCountValidation: {
                checked: Object.values(regionTotals).filter(item => item.contagemPagina !== null).length,
                mismatches: regionCountMismatches
            },
            totalsByWeek,
            totalsByCollectionWeek,
            totalsByDistributionWeek,
            totalsByReferenceWeek,
            clientsByCity,
            rows: canonicalRows,
            headersDetected: allHeaders,
            fieldMapping: {
                ...fields,
                regionSource: fields.region || '__controlRegion',
                distributorSource: fields.distributor || '__controlDistributor'
            },
            pageUrl: location.href
        };
    }

    function detectFields(headers) {
        return {
            // "Distribuidor Atende" não é o distribuidor selecionado. O nome correto
            // vem do cabeçalho agrupado "Distribuidor: ...".
            distributor: findHeader(headers, [
                /(^| )distribuidor( |$)/,
                /(^| )representante( |$)/
            ], [/atende/, /atendimento/]),
            region: findHeader(headers, [
                /(^| )regiao( |$)/,
                /(^| )setor( |$)/,
                /(^| )rota( |$)/
            ]),
            city: findHeader(headers, [
                /(^| )cidade( |$)/,
                /(^| )municipio( |$)/,
                /(^| )localidade( |$)/
            ]),
            qtdRemarcada: findHeader(headers, [
                /qtd.*remarc/,
                /qtde.*remarc/,
                /quantidade.*remarc/,
                /remarcad/
            ]),
            client: findHeader(headers, [
                /(^| )vendedora( |$)/,
                /(^| )vendedor( |$)/,
                /(^| )nome.*cliente( |$)/,
                /(^| )cliente( |$)/,
                /(^| )pessoa( |$)/
            ], [/cidade/]),
            cpf: findHeader(headers, [/(^| )cpf( |$)/, /documento/]),
            saldo: findHeader(headers, [/(^| )saldo( |$)/, /valor.*saldo/, /debito/]),
            noteNumber: findHeader(headers, [/nr.*nota/, /numero.*nota/, /(^| )nota( |$)/]),
            distributionWeek: findHeader(headers, [/distribuicao/]),
            collectionWeek: findHeader(headers, [/cobranca/]),
            situation: findHeader(headers, [/situacao/, /status/]),
            address: findHeader(headers, [/endereco/]),
            phones: findHeader(headers, [/telefone/]),
            distributorAttends: findHeader(headers, [/distribuidor.*atende/])
        };
    }

    function findHeader(headers, patterns, exclusions = []) {
        return headers.find(header => {
            const normalized = normalizeText(header);
            return patterns.some(pattern => pattern.test(normalized))
                && !exclusions.some(pattern => pattern.test(normalized));
        }) || '';
    }

    function valueOf(row, key) {
        return key ? String(row[key] ?? '').trim() : '';
    }

    function parseWeekIdentity(value) {
        const source = String(value || '').trim();
        if (!source || source === '—') return { week: 0, year: 0 };
        const match = source.match(/(?:sem(?:ana)?\.?\s*)?(\d{1,2})(?:\s*\/\s*(\d{2,4}))?/i);
        let week = Number(match?.[1] || 0);
        let year = Number(match?.[2] || 0);
        if (year > 0 && year < 100) year += 2000;
        if (!Number.isFinite(week) || week < 1 || week > 53) week = 0;
        return { week, year: Number.isFinite(year) ? year : 0 };
    }

    function addWeeks52(info, amount) {
        let week = Number(info?.week || 0);
        let year = Number(info?.year || 0);
        if (!week) return { week: 0, year: 0 };
        let total = week + Number(amount || 0);
        // O ciclo operacional do Nexus trabalha com 52 semanas.
        while (total > 52) {
            total -= 52;
            if (year) year += 1;
        }
        while (total < 1) {
            total += 52;
            if (year) year -= 1;
        }
        return { week: total, year };
    }

    function extractWeekNumber(value) {
        const source = String(value || '').trim();
        if (!source || source === '—') return 0;
        const labeled = source.match(/(?:sem(?:ana)?\.?\s*)?(\d{1,2})(?:\s*\/\s*\d{2,4})?/i);
        const n = Number(labeled?.[1] || 0);
        return Number.isFinite(n) && n >= 1 && n <= 53 ? n : 0;
    }

    function parseInteger(value) {
        const matches = String(value || '').match(/-?\d+/g);
        if (!matches) return 0;
        return Number.parseInt(matches.join(''), 10) || 0;
    }

    async function waitForDistributorMatch(profile, timeoutMs) {
        const started = Date.now();
        let best = null;
        while (Date.now() - started < timeoutMs) {
            best = findBestDistributor(profile);
            if (best && best.score >= 0.72) return best;
            await wait(250);
        }
        return best;
    }

    function findBestDistributor(profile) {
        const select = document.getElementById(CONFIG.distributorItem);
        if (!select) return null;

        const options = [...select.options]
            .filter(option => option.value && option.textContent.trim())
            .map(option => ({
                value: option.value,
                text: option.textContent.trim(),
                score: similarityScore(profile, option.textContent)
            }))
            .sort((a, b) => b.score - a.score);

        return options[0] || null;
    }

    function similarityScore(profile, optionText) {
        const profileNorm = normalizePersonName(profile);
        const optionNorm = normalizePersonName(optionText);
        if (!profileNorm || !optionNorm) return 0;
        if (profileNorm === optionNorm) return 1;
        if (optionNorm.includes(profileNorm)) return 0.98;

        const profileTokens = personTokens(profileNorm);
        const optionTokens = personTokens(optionNorm);
        if (!profileTokens.length || !optionTokens.length) return 0;

        const intersection = profileTokens.filter(token => optionTokens.includes(token));
        const coverage = intersection.length / profileTokens.length;
        const precision = intersection.length / optionTokens.length;
        const firstNameBonus = profileTokens[0] === optionTokens[0] ? 0.08 : 0;
        const firstTwoBonus = profileTokens.slice(0, 2).every((token, index) => optionTokens[index] === token) ? 0.10 : 0;
        return Math.min(1, coverage * 0.74 + precision * 0.08 + firstNameBonus + firstTwoBonus);
    }

    function normalizePersonName(value) {
        return normalizeText(value)
            .replace(/\b(inativa?|ativo|inativo)\b/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    function personTokens(value) {
        const stopWords = new Set(['de', 'da', 'do', 'das', 'dos', 'e']);
        return value.split(' ').filter(token => token.length > 1 && !stopWords.has(token));
    }

    function setApexItem(id, value) {
        const element = document.getElementById(id);
        if (!element) return;

        try {
            if (window.apex?.item) {
                window.apex.item(id).setValue(value, null, false);
            }
        } catch (error) {
            console.debug('[CICLOS/TERESINA] apex.item.setValue indisponível:', error);
        }

        if (element.matches('select, input:not([type="radio"])')) {
            element.value = value;
            element.dispatchEvent(new Event('input', { bubbles: true }));
            element.dispatchEvent(new Event('change', { bubbles: true }));
            return;
        }

        const radio = document.querySelector(`input[name="${CSS.escape(id)}"][value="${CSS.escape(String(value))}"]`)
            || document.getElementById(`${id}_${value}`);
        if (radio) {
            radio.checked = true;
            radio.dispatchEvent(new Event('change', { bubbles: true }));
        }
    }

    function lockPanel(message) {
        actionButton.disabled = true;
        profileSelect.disabled = true;
        actionButton.textContent = 'Processando...';
        setStatus(message, 'warning');
    }

    function unlockPanel() {
        actionButton.disabled = false;
        profileSelect.disabled = false;
        actionButton.textContent = 'Filtrar e enviar dados';
    }

    function setStatus(message, kind = 'info') {
        if (!statusBox) return;
        statusBox.textContent = message;
        statusBox.dataset.kind = kind;
    }

    function toArray(value) {
        if (Array.isArray(value)) return value.filter(item => item != null);
        if (value && typeof value === 'object') return Object.values(value).filter(item => item != null);
        return [];
    }

    function makeProfileKey(profile) {
        const normalized = normalizeKey(profile) || 'perfil';
        let hash = 2166136261;
        for (const char of String(profile || '')) {
            hash ^= char.charCodeAt(0);
            hash = Math.imul(hash, 16777619);
        }
        return `${normalized}_${(hash >>> 0).toString(36)}`;
    }

    function normalizeKey(value) {
        return normalizeText(value)
            .replace(/[^a-z0-9]+/g, '_')
            .replace(/^_+|_+$/g, '');
    }

    function normalizeText(value) {
        return String(value || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/[()\[\]{}.,;:/\\|_-]+/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    function cleanCellText(element) {
        if (!element) return '';
        return String(element.textContent || '')
            .replace(/\u00a0/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    const FIREBASE_KEY_ENCODING = 'percent-v1';

    function encodeFirebaseKey(key) {
        const text = String(key ?? '');
        if (!text) return '%00EMPTY%';
        return text
            .replace(/%/g, '%25')
            .replace(/[.#$\[\]\/\u0000-\u001F\u007F]/g, char =>
                `%${char.charCodeAt(0).toString(16).padStart(2, '0').toUpperCase()}`
            );
    }

    function encodeFirebaseObjectKeys(value) {
        if (Array.isArray(value)) return value.map(encodeFirebaseObjectKeys);
        if (!value || typeof value !== 'object') return value;

        const output = {};
        for (const [key, item] of Object.entries(value)) {
            output[encodeFirebaseKey(key)] = encodeFirebaseObjectKeys(item);
        }
        return output;
    }

    function firebaseRequest(method, path, body) {
        const url = `${CONFIG.firebaseBase}/${path.replace(/^\/+/, '')}`;
        return new Promise((resolve, reject) => {
            GM_xmlhttpRequest({
                method,
                url,
                headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
                data: body === undefined ? undefined : JSON.stringify(body),
                timeout: 30000,
                onload: response => {
                    if (response.status < 200 || response.status >= 300) {
                        reject(new Error(`Firebase respondeu ${response.status}: ${response.responseText || 'erro desconhecido'}`));
                        return;
                    }
                    if (!response.responseText) {
                        resolve(null);
                        return;
                    }
                    try {
                        resolve(JSON.parse(response.responseText));
                    } catch {
                        resolve(response.responseText);
                    }
                },
                onerror: () => reject(new Error('Falha de rede ao acessar o Firebase.')),
                ontimeout: () => reject(new Error('Tempo esgotado ao acessar o Firebase.'))
            });
        });
    }

    function wait(ms) {
        return new Promise(resolve => window.setTimeout(resolve, ms));
    }
})();