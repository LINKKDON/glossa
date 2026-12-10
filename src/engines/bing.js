ENGINES['必应翻译'] = defineEngine({
    maxChars: 1000,
    session: null,
    pending: null,
    pendingCn: null,
    useCn: false,
    auth(force) {
        if (this.session && !force && Date.now() < this.session.expire) return Promise.resolve(this.session);
        // 正在鉴权的站点已被其他批次换掉时重新发起, 不复用旧站点的结果
        if (!this.pending || this.pendingCn !== this.useCn) {
            const wantCn = this.useCn;
            const p = (async () => {
                const base = wantCn ? 'https://cn.bing.com' : 'https://www.bing.com';
                const res = await request({ method: 'GET', url: base + '/translator', anonymous: true });
                const html = res.responseText || '';
                const IG = (/IG:"([^"]+)"/.exec(html) || [])[1];
                const IID = (/data-iid="([^"]+)"/.exec(html) || [])[1] || 'translator.5028';
                const abuse = /params_AbusePreventionHelper\s*=\s*\[(\d+),"([^"]+)",(\d+)/.exec(html);
                if (!IG || !abuse) throw new TranslateError('必应鉴权信息获取失败');
                let origin = base;
                try { if (res.finalUrl) origin = new URL(res.finalUrl).origin; } catch (e) { /* ignore */ }
                const cn = new URL(origin).hostname === 'cn.bing.com'; // 按实际落地站点记录(www 可能被跳转到 cn)
                const ttl = Math.min(Number(abuse[3]) || 3600000, 3600000);
                const session = { cn, origin, IG, IID, sigKey: abuse[1], sig: abuse[2], seq: 1, expire: Date.now() + ttl - 60000 };
                // 鉴权期间站点已被换掉: 迟到的结果只给本次请求用, 不写入共享会话
                if (this.useCn === wantCn) { this.useCn = cn; this.session = session; }
                return session;
            })().finally(() => { if (this.pending === p) this.pending = null; });
            this.pending = p;
            this.pendingCn = wantCn;
        }
        return this.pending;
    },
    async translate(text) {
        // 站点不可用/被拦截/限流时丢弃会话并换另一个站点; cn 取自本次实际使用的站点, 避免并发批次重复翻转
        const failover = cn => { if (this.useCn === cn) { this.session = null; this.useCn = !cn; } };
        let s = null;
        for (let attempt = 0; attempt < 2; attempt++) {
            const tried = this.useCn;
            s = null;
            let res;
            try {
                s = await this.auth(attempt > 0);
                res = await request({
                    method: 'POST',
                    url: `${s.origin}/ttranslatev3?isVertical=1&IG=${s.IG}&IID=${s.IID}.${s.seq++}`,
                    data: formBody({ fromLang: 'auto-detect', to: 'zh-Hans', text, tryFetchingGenderDebiasedTranslations: 'true', ['tok' + 'en']: s.sig, key: s.sigKey }),
                    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Referer': s.origin + '/translator' },
                    anonymous: true,
                });
            } catch (err) {
                failover(s ? s.cn : tried); // 鉴权失败/网络错误/被拦截: 下一次重试换站点
                throw err;
            }
            let data = null;
            try { data = JSON.parse(res.responseText); } catch (e) { /* 验证页等非 JSON 响应 */ }
            const item = Array.isArray(data) && data[0] && data[0].translations && data[0].translations[0];
            if (item && typeof item.text === 'string') return item.text;
            // 205: 会话过期或被限流, 同一会话重试没有意义: 立即换站点并报错
            if (res.status === 205 || (data && data.statusCode === 205)) {
                failover(s.cn);
                throw new TranslateError('必应翻译被限流或会话失效（205）');
            }
            // 其他 JSON 错误(如 statusCode 400)通常由文本本身引起, 换会话/站点无用: 直接报错
            if (data && typeof data === 'object' && !Array.isArray(data) && data.statusCode) {
                throw new TranslateError(`必应翻译返回异常（${data.statusCode}）`);
            }
            // 非 JSON(验证页等): 强制重新鉴权再试一次
        }
        failover(s.cn); // 重新鉴权后仍是验证页: 下次换另一个站点
        throw new TranslateError('必应翻译返回异常');
    },
});

