window.__ModuleLoader__.load({
  id: '@dawn2766/dsh-plugin-search',
  factory(require) {
    const React = require('react');
    const { createElement: h, useEffect, useId, useRef, useState } = React;
    const namespace = 'dawn-search';
    const engines = ['keenable', 'exa', 'tavily', 'firecrawl'];
    const operations = ['search', 'fetch'];
    const limit = 32;

    // Keep both dictionaries in the module: a browser factory cannot require locale JSON.
    const copy = {
      title: ['轻搜', 'Light Search'],
      operation: ['网页操作', 'Web operation'],
      search: ['网页搜索', 'Web search'],
      fetch: ['网页抓取', 'Web fetch'],
      priority: ['引擎优先级', 'Engine priority'],
      hint: ['拖动左侧手柄调整优先级，越靠上越优先。松开后自动保存。', 'Drag the handles on the left to reorder engines. Top runs first. Drop to save.'],
      picker: ['未生效？请在「插件 → 官方 → 网页搜索与获取」分别选择「轻搜 · Light Search」并保存。', 'Not active? Under Plugins → Official → Web search and fetch, choose “轻搜 · Light Search” for each provider and save.'],
      checked: ['本次检测：{status}', 'Check result: {status}'],
      discardRefresh: ['取消编辑并刷新', 'Discard edit and refresh'],
      searchPrivacy: ['搜索词会发送给实际使用的引擎，包括备用服务。Keenable 和 Firecrawl 的免密接口均有调用限制，可单独关闭。', 'Engines used for a search, including fallbacks, receive your query. Keenable Free and Firecrawl Free use rate-limited public APIs. You can disable either one.'],
      fetchPrivacy: ['抓取仅限公开网址。云服务和 Jina Reader 会收到交给它们的网址；只想直接访问时，请关闭其他引擎。', 'Fetch is for public URLs only. Cloud engines and Jina Reader receive the URLs they fetch. Disable other engines to use direct fetch only.'],
      unavailableRoute: ['{op}没有可用的引擎。请启用免密引擎，或为已开启的服务添加并启用密钥。', 'No engine is ready for {op}. Enable a keyless engine or add and enable a key for an active service.'],
      lastEngine: ['请至少保留一个启用的引擎。', 'Keep at least one engine enabled.'],
      keenable: ['Keenable', 'Keenable'], exa: ['Exa', 'Exa'], tavily: ['Tavily', 'Tavily'],
      firecrawl: ['Firecrawl', 'Firecrawl'],
      'keenable-free': ['Keenable 免密', 'Keenable Free'], 'firecrawl-free': ['Firecrawl 免密', 'Firecrawl Free'],
      limited: ['限量使用', 'Usage limits'],
      direct: ['直接抓取', 'Direct fetch'], jina: ['Jina Reader', 'Jina Reader'],
      keyless: ['免密', 'No key needed'],
      keyCount: ['已启用 {active}/{total} 条密钥', '{active}/{total} keys enabled'],
      attention: ['{n} 条需关注', 'Review: {n}'],
      keyLabel: ['管理 {name} 的 API 密钥', 'Manage {name} API keys'],
      enableEngine: ['启用{op}引擎 {name}', 'Enable {name} for {op}'],
      reorder: ['调整 {name} 的优先级', 'Reorder {name}'],
      dragHelp: ['拖动排序，按 Esc 取消。也可用 ↑ ↓ 调整，Home 置顶，End 置底。', 'Drag to reorder, Esc to cancel. Use ↑ ↓ to move, Home for first or End for last.'],
      position: ['第 {n} 位，共 {total} 位', 'Position {n} of {total}'],
      reordered: ['已保存：{name} 排在第 {n} 位。', 'Saved: {name} is now in position {n}.'],
      keys: ['API 密钥', 'API keys'],
      shared: ['同一服务的密钥由搜索和抓取共用。密钥存入 DSH 凭证库，保存后仅显示末四位。', 'Search and fetch share this service’s keys. DSH stores them as credentials and shows only the last four characters.'],
      testCost: ['检测会调用真实的{op}接口，可能消耗额度。', 'Checks call the live {op} API and may use credits.'],
      add: ['添加密钥', 'Add keys'], addN: ['添加 ({n})', 'Add ({n})'],
      replace: ['替换', 'Replace'], remove: ['删除', 'Delete'], cancel: ['取消', 'Cancel'],
      newKey: ['替换密钥 {mask}', 'Replace key {mask}'],
      deleteKey: ['从轻搜删除 {mask}？这不会在服务商处撤销密钥。', 'Delete {mask} from Light Search? This won’t revoke it with the provider.'],
      keyHint: ['可再添加 {n} 条。多条请分行粘贴或用逗号隔开。', 'Room for {n} more. Paste one per line or separate with commas.'],
      placeholder: ['粘贴 API 密钥', 'Paste API key(s)'], single: ['输入一条新的 API 密钥', 'Enter one new API key'],
      enableKey: ['启用密钥 {mask}', 'Enable key {mask}'],
      keyAction: ['{action}密钥 {mask}', '{action} key {mask}'],
      check: ['检测', 'Check'], checkAll: ['检测已启用项 ({n})', 'Check enabled ({n})'],
      confirmBatch: ['依次检测 {n} 条已启用的密钥？将发起最多 {n} 次{op}请求。', 'Check {n} enabled keys in sequence? This sends up to {n} {op} requests.'],
      start: ['开始检测', 'Start checks'], stop: ['停止后续检测', 'Stop after this key'], stopping: ['正在停止…', 'Stopping…'],
      progress: ['正在检测第 {n}/{total} 条 · {mask}', 'Checking {n}/{total} · {mask}'],
      batchDone: ['已检测 {n}/{total} 条，{passed} 条通过。', 'Checked {n}/{total} keys. Passed: {passed}.'],
      loading: ['正在读取设置…', 'Loading settings…'], saving: ['正在保存…', 'Saving…'], checking: ['正在检测…', 'Checking…'],
      refresh: ['刷新', 'Refresh'], retry: ['重试', 'Retry'], refreshed: ['已刷新', 'Refreshed'], saved: ['已保存', 'Saved'],
      added: ['已添加 {n} 条密钥。', 'Keys added: {n}.'], replaced: ['已替换密钥。', 'Key replaced.'], removed: ['已删除密钥。', 'Key deleted.'],
      readyAt: ['{time} 后可重试', 'Retry after {time}'], latency: ['{ms} 毫秒', '{ms} ms'],
      unknown: ['未检测', 'Not checked'], ok: ['可用', 'Available'], auth: ['鉴权失败', 'Authentication failed'],
      quota: ['额度不足', 'Out of credits'], rate_limit: ['触发限流', 'Rate limited'], timeout: ['请求超时', 'Timed out'],
      network: ['网络异常', 'Network error'], unavailable: ['服务不可用', 'Service unavailable'], rejected: ['请求被拒绝', 'Request rejected'],
      empty: ['无结果', 'No results'], blocked: ['访问受限', 'Access blocked'], oversized: ['响应过大', 'Response too large'], bad_response: ['响应异常', 'Invalid response'],
      format: ['每条密钥需为 8–512 个可打印的 ASCII 字符，不含空格和逗号。', 'Each key must contain 8–512 printable ASCII characters, excluding spaces and commas.'],
      invalid: ['设置无效，请检查后重试。', 'Invalid settings. Check your changes and try again.'],
      duplicate: ['该服务已有此密钥，或输入中有重复项。', 'This service already has that key, or the input contains duplicates.'],
      missing: ['找不到这条密钥。请刷新后重试。', 'Key not found. Refresh and try again.'],
      conflict: ['设置已在别处更改。本次未保存，请刷新后重试。', 'Settings changed elsewhere. Your change was not saved. Refresh and try again.'],
      limit: ['每个服务最多添加 32 条密钥。', 'Each service can store up to 32 keys.'],
      storage: ['无法读写 DSH 凭证库，请稍后重试。', 'Could not access the DSH credential store. Try again later.'],
      busy: ['服务正忙，请稍后重试。', 'Service busy. Try again shortly.'],
      offline: ['无法确认操作结果。请检查轻搜是否已启用，并刷新查看最新状态。', 'Could not confirm the result. Check that Light Search is enabled and refresh to see its current status.'],
      denied: ['仅 DSH 所有者可以管理轻搜，请检查登录状态。', 'Only the DSH owner can manage Light Search. Check your sign-in.'],
    };

    const errors = new Set(['invalid', 'duplicate', 'missing', 'conflict', 'limit', 'storage', 'busy', 'offline', 'denied']);
    async function manage(input, signal) {
      const response = await fetch('/__dawn-search/manage', {
        method: 'POST', mode: 'same-origin', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
        headers: { 'content-type': 'application/json' }, body: JSON.stringify(input),
        signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
      });
      if (response.status === 401 || response.status === 403) throw new Error('denied');
      const { ok, state, error } = await response.json();
      if (!response.ok || ok !== true) throw new Error(errors.has(error) ? error : 'offline');
      if (!Array.isArray(state?.keys) || !operations.every(op => Array.isArray(state.routes?.[op]))) throw new Error('offline');
      return state;
    }

    // A page has one active transaction. Never put a write payload or a raw error in React state.
    function useManager() {
      const [state, setState] = useState(null);
      const [busy, setBusy] = useState(null);
      const [notice, notify] = useState(null);
      const active = useRef(null);

      async function run(input, place = 'routes', success) {
        if (active.current) return false;
        const task = { controller: new AbortController(), stop: false };
        active.current = task;
        const { signal } = task.controller;
        const request = async data => {
          const result = await manage(data, signal);
          signal.throwIfAborted();
          setState(result);
          return result;
        };
        const { action } = input;
        notify(null);
        setBusy({ place, action });
        try {
          if (action === 'batch') {
            const total = input.items.length;
            let n = 0, passed = 0;
            try {
              for (const { id, mask } of input.items) {
                if (task.stop) break;
                setBusy({ place, action, total, n, mask, id });
                const result = await request({ action: 'check', id, op: input.op });
                if (result.keys.find(key => key.id === id)?.status === 'ok') passed++;
                n++;
              }
            } finally {
              if (!signal.aborted) await request({ action: 'status' });
            }
            notify({ place, text: 'batchDone', args: { total, n, passed } });
          } else {
            const result = await request(input);
            if (action === 'check') {
              const status = result.keys.find(k => k.id === input.id)?.byOp?.[input.op]?.status;
              notify({ place, text: 'checked', status: status || 'unknown' });
            } else if (success) notify(success);
          }
          return true;
        } catch (error) {
          if (!signal.aborted) {
            const text = errors.has(error?.message) ? error.message : 'offline';
            if (text === 'denied') setState(null);
            notify({ place: text === 'denied' ? 'routes' : place, text, error: true });
          }
          return false;
        } finally {
          if (active.current === task) {
            active.current = null;
            setBusy(null);
          }
        }
      }

      useEffect(() => {
        run({ action: 'status' });
        return () => {
          active.current?.controller.abort();
          active.current = null;
        };
      }, []);

      function stop() {
        if (active.current) active.current.stop = true;
        setBusy(current => current && { ...current, stopping: true });
      }
      return { state, busy, notice, notify, run, stop };
    }

    function Feedback({ t, place, model }) {
      const { busy, notice } = model;
      if (busy?.place === place) {
        const { action, n, total, mask, stopping } = busy;
        const batch = action === 'batch';
        const text = batch ? t('progress', { n: n + 1, total, mask }) :
          t(action === 'check' ? 'checking' : action === 'status' ? 'loading' : 'saving');
        return h('div', { className: 'ls-feedback', role: 'status' },
          h('div', { className: 'ls-flex' }, text, batch && h('button', { type: 'button', autoFocus: true, onClick: model.stop, disabled: stopping }, t(stopping ? 'stopping' : 'stop'))),
          h('progress', { 'aria-label': text, max: total, value: n }));
      }
      if (notice?.place !== place) return null;
      const args = notice.status ? { status: t(notice.status) } : notice.args;
      return h('div', { className: 'ls-feedback', role: notice.error ? 'alert' : 'status' }, t(notice.text, args));
    }

    const paths = {
      search: 'M16.7 16.7 21 21 M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0 M7 9h7 M7 12h4',
      fetch: 'M14 3H5v18h14V8L14 3Zm0 0v5h5M9 12h6m-6 4h5',
      up: 'm6 15 6-6 6 6', down: 'm6 9 6 6 6-6', plus: 'M12 5v14M5 12h14',
      refresh: 'M20 5v6h-6M4 19v-6h6M20 11a8.1 8.1 0 0 0-14-4m-2 6a8.1 8.1 0 0 0 14 4',
    };
    function Icon({ name = 'search', size = 16 }) {
      return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
      h('path', { d: paths[name] }));
    }

    function Switch({ enabled, label, disabled, toggle }) {
      return h('button', { type: 'button', className: 'ls-switch', role: 'switch', 'aria-checked': enabled,
        'aria-label': label, 'aria-disabled': disabled, onClick: disabled ? undefined : toggle }, h('span'));
    }

    // Uncontrolled password input: only a count and a validation code leave the element before submitting.
    function KeyEditor({ t, editor, keys, op, model, close, mobile }) {
      const field = useRef(null);
      const [count, setCount] = useState(0);
      const { action, id, mask, engine } = editor;
      const add = action === 'add', batch = action === 'batch';
      const items = keys.filter(key => key.enabled);
      const pending = !!model.busy;
      const feedback = 'editor';
      const hintId = useId();
      const read = () => field.current.value.split(/[,，]/).map(value => value.trim()).filter(Boolean);
      const fail = text => model.notify({ place: feedback, text, error: true });
      function changed() {
        setCount(read().length);
        model.notify(null);
      }
      function paste(event) {
        // Password inputs would otherwise concatenate lines, silently creating a different key.
        if (pending) return;
        const text = event.clipboardData.getData('text/plain');
        if (!/[\r\n]/.test(text)) return;
        event.preventDefault();
        field.current.setRangeText(text.replace(/\r\n?|\n/g, ','), field.current.selectionStart, field.current.selectionEnd, 'end');
        changed();
      }
      async function submit(event) {
        event.preventDefault();
        if (pending) return;
        if (batch) {
          close();
          await model.run({ action, items, op }, engine);
          return;
        }
        let input = { action, id };
        if (field.current) {
          const values = read();
          if (!values.length || (!add && values.length !== 1) || values.some(value => !/^[\x21-\x2b\x2d-\x7e]{8,512}$/.test(value))) return fail('format');
          if (add && values.length + keys.length > limit) return fail('limit');
          if (new Set(values).size !== values.length) return fail('duplicate');
          input = add ? { action, engine, values } : { action, id, value: values[0] };
        }
        const text = add ? 'added' : action === 'replace' ? 'replaced' : 'removed';
        if (await model.run(input, feedback, { place: engine, text, args: { n: count } })) close(true);
      }
      const message = batch ? t('confirmBatch', { n: items.length, op: t(op) }) : t('deleteKey', { mask });
      return h('form', { className: 'ls-edit', onSubmit: submit, autoComplete: 'off', onKeyDown(event) {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          if (!pending) close();
        }
      } },
      add || action === 'replace' ? h(React.Fragment, null,
        h('label', null, h('strong', null, add ? t('add') : t('newKey', { mask })),
          h('input', { ref: field, type: 'password', autoComplete: 'new-password', autoCapitalize: 'none',
            autoCorrect: 'off', spellCheck: false, dir: 'ltr', autoFocus: !mobile, required: true, readOnly: pending,
            placeholder: t(add ? 'placeholder' : 'single'), onInput: changed, onPaste: paste,
            'aria-describedby': add ? hintId : undefined })),
        add && h('p', { id: hintId }, t('keyHint', { n: limit - keys.length }))) : h('div', null, message),
      h(Feedback, { t, model, place: feedback }),
      h('div', { className: 'ls-actions ls-end' },
        model.notice?.place === feedback && ['offline', 'missing'].includes(model.notice.text) &&
          h('button', { type: 'button', disabled: pending, onClick: () => {
            close();
            model.run({ action: 'status' }, 'routes', { place: 'routes', text: 'refreshed' });
          } }, t('discardRefresh')),
        h('button', { type: 'button', disabled: pending, autoFocus: !add && action !== 'replace', onClick: () => close() }, t('cancel')),
        h('button', { type: 'submit', disabled: pending || ((add || action === 'replace') && !count),
          className: action === 'remove' ? 'ls-danger' : 'ls-primary' }, batch ? t('start') : add ? t('addN', { n: count }) : t(action))));
    }

    function formatTime(ms, lang) {
      const options = { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' };
      try { return new Date(ms).toLocaleString(lang, options); }
      catch { return new Date(ms).toLocaleString(undefined, options); }
    }

    function KeyRow({ item, panel }) {
      const { t, editor, edit, op, model, locked, lang, now } = panel;
      const { id, enabled, mask, readyAt } = item;
      const { checkedAt, latency, status = 'unknown' } = item.byOp?.[op] || {};
      const details = [t(op), checkedAt && formatTime(checkedAt, lang),
        Number.isFinite(latency) && t('latency', { ms: latency })].filter(Boolean);
      const statusClass = status === 'unknown' ? '' : status === 'ok' ? 'ls-ok' : 'ls-warning';
      function actionButton(action) {
        const label = t('keyAction', { action: t(action), mask });
        return h('button', { type: 'button', 'aria-label': label, disabled: locked,
          className: action === 'remove' ? 'ls-remove' : '',
          onClick: action === 'check' ? event => {
            panel.returnTo.current = event.currentTarget;
            model.run({ action, op, id }, id);
          } : event => edit(action, event, item) }, t(action));
      }
      return h('li', { className: 'ls-key' },
        h('div', { className: 'ls-flex' },
          h('div', null,
            h('div', { className: 'ls-actions' }, h('code', { dir: 'ltr' }, mask),
              h('span', { className: statusClass, 'aria-live': 'polite' }, t(status))),
            details.length > 0 && h('p', null, details.join(' · ')),
            readyAt > now && h('p', { className: 'ls-warning' }, t('readyAt', { time: formatTime(readyAt, lang) }))),
          h('div', { className: 'ls-actions' }, actionButton('check'), actionButton('replace'), actionButton('remove'),
            h(Switch, { enabled, label: t('enableKey', { mask }), disabled: locked,
              toggle: () => model.run({ action: 'toggle', id, enabled: !enabled }, id, { place: id, text: 'saved' }) }))),
        h(Feedback, { t, model, place: id }),
        editor?.id === id && h(KeyEditor, panel));
    }

    function KeyPanel(panel) {
      const { t, keys, engine, op, model, locked, editor, edit, panelId } = panel;
      const n = keys.filter(key => key.enabled).length;
      return h('div', { className: 'ls-panel', id: panelId },
        h('div', { className: 'ls-flex' }, h('strong', null, t('keys')),
          (!editor || keys.length > 0) && h('div', { className: 'ls-actions' },
            n > 1 && h('button', { type: 'button', disabled: locked, onClick: event => edit('batch', event) }, t('checkAll', { n })),
            h('button', { type: 'button', className: 'ls-link', disabled: locked || keys.length >= limit,
              title: keys.length >= limit ? t('limit') : undefined, onClick: event => edit('add', event) }, h(Icon, { name: 'plus' }), t('add')))),
        h('p', null, t('shared')),
        keys.length > 0 && h('p', null, t('testCost', { op: t(op) })),
        h(Feedback, { t, model, place: engine }),
        editor && !editor.id && h(KeyEditor, panel),
        h('ul', null, keys.map(item => h(KeyRow, { key: item.id, item, panel }))));
    }

    function reordered(rows, from, to) {
      if (from === to || to < 0 || to >= rows.length) return rows;
      const result = rows.slice();
      result.splice(to, 0, ...result.splice(from, 1));
      return result;
    }

    // Compare the lifted row's top against the midpoints of the remaining
    // rows with its original gap removed. A tall, expanded row can still
    // occupy either end, even when it is taller than all its neighbours.
    function dropPosition(heights, from, pointerTop) {
      const height = heights[from];
      const limit = heights.reduce((sum, h) => sum + h, 0) - height;
      const top = Math.max(0, Math.min(limit, pointerTop));
      let offset = 0, origin = 0, to = 0;
      for (const [i, h] of heights.entries()) {
        if (i === from) {
          origin = offset;
        } else {
          if (top >= offset + h / 2) to++;
          offset += h;
        }
      }
      return { dy: top - origin, height, to };
    }

    // Keep the DOM order stable during capture. Untransformed layout offsets
    // make the drop thresholds independent of the animated preview.
    function useReorder(rows, locked, save, t) {
      const list = useRef(null);
      const session = useRef(null);
      const [drag, setDrag] = useState(null);
      const [pending, setPending] = useState(null);

      async function commit(from, to, handle) {
        const next = reordered(rows, from, to);
        if (next === rows) return;
        const focused = handle.ownerDocument.activeElement === handle;
        setPending(next);
        try {
          await save(next, { place: 'routes', text: 'reordered', args: { name: t(rows[from].id), n: to + 1 } });
        } finally {
          setPending(null);
          if (focused && handle.isConnected && handle.ownerDocument.activeElement === handle.ownerDocument.body) {
            handle.focus({ preventScroll: true });
          }
          if (handle.matches(':focus-visible')) handle.scrollIntoView({ block: 'nearest' });
        }
      }

      function begin(event, from) {
        if (locked || session.current || !event.isPrimary || event.button !== 0) return;
        const handle = event.currentTarget;
        const view = handle.ownerDocument.defaultView;
        const element = list.current;
        const item = element.children[from];
        const start = event.clientY;
        const grab = start - item.getBoundingClientRect().top;
        const pointer = event.pointerId;
        let active = false, to = from, y = start, frame;
        try { handle.setPointerCapture(pointer); } catch { return; }
        setDrag({ from, to: from });
        handle.focus({ preventScroll: true });

        function preview() {
          const heights = Array.from(element.children, row => row.offsetHeight);
          const position = y - element.getBoundingClientRect().top - grab;
          const { dy, height, to: target } = dropPosition(heights, from, position);
          element.style.setProperty('--ls-dy', `${dy}px`);
          element.style.setProperty('--ls-gap', `${height}px`);
          if (!active || target !== to) {
            active = true;
            to = target;
            setDrag({ from, to });
          }
        }
        function schedule() {
          if (frame != null) return;
          frame = view.requestAnimationFrame(() => {
            frame = null;
            preview();
            // The browser knows which ancestor clips this handle. Scroll just
            // enough to reveal it and its edge margin, without querying host UI.
            handle.scrollIntoView({ behavior: 'instant', block: 'nearest', inline: 'nearest' });
          });
        }
        function move(e) {
          if (e.pointerId !== pointer) return;
          y = e.clientY;
          if (!active && Math.abs(y - start) < 4) return;
          schedule();
        }
        function release() {
          session.current = null;
          if (frame != null) view.cancelAnimationFrame(frame);
          view.removeEventListener('keydown', escape, true);
          view.removeEventListener('blur', cancel);
          view.removeEventListener('scroll', scroll, true);
          if (handle.hasPointerCapture(pointer)) handle.releasePointerCapture(pointer);
          element.style.removeProperty('--ls-dy');
          element.style.removeProperty('--ls-gap');
        }
        function finish(e) {
          if (e.pointerId !== pointer) return;
          y = e.clientY;
          if (active || Math.abs(y - start) >= 4) preview();
          release();
          setDrag(null);
          if (active && from !== to) commit(from, to, handle);
        }
        function cancel() { release(); setDrag(null); }
        function escape(e) {
          if (e.key !== 'Escape') return;
          e.preventDefault();
          e.stopPropagation();
          cancel();
        }
        function scroll() { if (active) schedule(); }
        session.current = { pointer, move, finish, cancel, release };
        view.addEventListener('keydown', escape, true);
        view.addEventListener('blur', cancel);
        view.addEventListener('scroll', scroll, true);
      }
      React.useLayoutEffect(() => () => session.current?.release(), []);
      React.useLayoutEffect(() => { session.current?.cancel(); }, [rows, locked]);

      function grip(index, id, rank) {
        const label = t('reorder', { name: t(id) });
        const disabled = locked || !!drag && drag.from !== index;
        const cancel = e => { if (session.current?.pointer === e.pointerId) session.current.cancel(); };
        return h('span', { className: 'ls-grip', role: 'slider', tabIndex: disabled ? -1 : 0,
          'aria-label': label, title: `${label} · ${t('dragHelp')}`, 'aria-disabled': disabled,
          'aria-orientation': 'vertical', 'aria-valuemin': 1, 'aria-valuemax': rows.length,
          'aria-valuenow': rank, 'aria-valuetext': t('position', { n: rank, total: rows.length }),
          onPointerDown: e => begin(e, index), onPointerMove: e => session.current?.move(e),
          onPointerUp: e => session.current?.finish(e), onPointerCancel: cancel, onLostPointerCapture: cancel,
          onKeyDown(e) {
            if (locked || session.current || e.altKey || e.ctrlKey || e.metaKey) return;
            const target = { ArrowUp: index - 1, ArrowDown: index + 1, Home: 0, End: rows.length - 1 }[e.key];
            if (!Number.isInteger(target)) return;
            e.preventDefault();
            e.stopPropagation();
            commit(index, target, e.currentTarget);
          } },
        h('svg', { width: 16, height: 20, viewBox: '0 0 16 20', fill: 'currentColor', 'aria-hidden': true },
          [4, 10, 16].flatMap(cy => [5, 11].map(cx => h('circle', { key: `${cx}-${cy}`, cx, cy, r: 1.55 })))));
      }
      return { list, drag, grip, rows: pending ?? rows };
    }

    function EngineRow({ row, index, page }) {
      const { model, t, op, locked, expanded, expand, edit, save, panelId, anchor } = page;
      const { id, enabled } = row;
      const name = t(id);
      const cloud = engines.includes(id);
      const open = id === expanded;
      const keys = model.state.keys.filter(item => item.engine === id).map((item, i) => ({
        ...item, mask: `#${i + 1} ${item.mask}`,
      }));
      const active = keys.filter(item => item.enabled);
      const warnings = active.filter(item => item.readyAt > page.now ||
        ['auth', 'quota', 'rate_limit'].includes(item.byOp?.[op]?.status)).length;
      const routes = model.state.routes[op];
      const { drag, grip } = page.sort;
      const lifted = drag?.from === index;
      const shift = drag && index > drag.from && index <= drag.to ? -1
        : drag && index < drag.from && index >= drag.to ? 1 : 0;
      const rank = (lifted ? drag.to : index + shift) + 1;
      function toggle() {
        save(routes.map(item => item === row ? { id, enabled: !enabled } : item));
      }
      function toggleKeys(event) {
        model.notify(null);
        expand(open ? null : id);
        if (!open && !keys.length) edit('add', event, null, id);
      }
      const nameAndStatus = [h('strong', { key: 'name' }, name),
        h('span', { key: 'status', className: `ls-info${cloud ? ' ls-link' : ''}` },
          warnings > 0 && h('span', { className: 'ls-warning' }, t('attention', { n: warnings })),
          cloud ? (keys.length ? t('keyCount', { active: active.length, total: keys.length }) : t('add')) : t(id.endsWith('-free') ? 'limited' : 'keyless'),
          cloud && h(Icon, { name: open ? 'up' : 'down', size: 14 }))];
      return h('li', { className: `ls-engine${lifted ? ' ls-lifted' : ''}`,
        style: shift ? { transform: `translateY(calc(${shift} * var(--ls-gap)))` } : undefined },
        h('div', { className: 'ls-row' },
          grip(index, id, rank),
          h('span', { className: 'ls-rank', 'aria-hidden': true }, rank),
          cloud ? h('button', { type: 'button', className: 'ls-name', ref: open ? anchor : null,
            'aria-expanded': open, 'aria-controls': open ? panelId : undefined,
            title: t('keyLabel', { name }), 'aria-disabled': locked, onClick: locked ? undefined : toggleKeys }, nameAndStatus)
            : h('div', { className: 'ls-name' }, nameAndStatus),
          h(Switch, { label: t('enableEngine', { name, op: t(op) }), disabled: locked, toggle, enabled })),
        open && h(KeyPanel, { ...page, engine: id, keys }));
    }

    function Tabs({ t, op, change, locked, prefix }) {
      const buttons = useRef({});
      return h('div', { className: 'ls-tabs', role: 'tablist', 'aria-label': t('operation') },
        operations.map(value => h('button', { key: value, type: 'button', role: 'tab',
          'aria-selected': value === op, 'aria-controls': `${prefix}-panel`, 'aria-disabled': locked,
          tabIndex: value === op ? 0 : -1, id: `${prefix}-${value}`, ref: node => { buttons.current[value] = node; },
          onClick: () => { if (!locked) change(value); },
          onKeyDown(event) {
            if (locked || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            const next = event.key === 'Home' ? 'search' : event.key === 'End' ? 'fetch' : operations.find(id => id !== op);
            change(next);
            buttons.current[next].focus();
          } }, h(Icon, { name: value }), t(value))));
    }

    function Page({ t, useMobile, lang }) {
      const mobile = useMobile();
      const prefix = useId();
      const model = useManager();
      const { state, busy, notice, notify, run } = model;
      const [op, select] = useState('search');
      const [expanded, expand] = useState(null);
      const [editor, setEditor] = useState(null);
      const anchor = useRef(null);
      const returnTo = useRef(null);
      const sort = useReorder(state?.routes[op], !!(busy || editor), save, t);
      const locked = !!(busy || editor || sort.drag);

      // Wake up only when the next cooldown expires, without polling the Host.
      const [, tick] = useState(0);
      const now = Date.now();
      const next = Math.min(...(state?.keys || []).map(item => item.readyAt).filter(ms => ms > now));
      useEffect(() => {
        if (Number.isFinite(next)) {
          const timeout = setTimeout(() => tick(n => n + 1), Math.max(0, next - Date.now()) + 10);
          return () => clearTimeout(timeout);
        }
      }, [next]);
      useEffect(() => {
        if (!state) setEditor(null);
        if (!editor && !busy && returnTo.current) {
          (returnTo.current.isConnected ? returnTo.current : anchor.current)?.focus();
          returnTo.current = null;
        }
      }, [editor, state, busy]);
      useEffect(() => {
        if (!notice || notice.error || notice.text === 'batchDone') return;
        const timeout = setTimeout(() => notify(null), 4500);
        return () => clearTimeout(timeout);
      }, [notice]);

      function edit(action, event, item, engine = expanded) {
        returnTo.current = event.currentTarget;
        notify(null);
        setEditor({ action, engine, id: item?.id, mask: item?.mask });
      }
      function close(saved = false) {
        if (!saved && editor?.action === 'add' && !state.keys.some(key => key.engine === expanded)) expand(null);
        setEditor(null);
        notify(message => message?.place === 'editor' ? null : message);
      }
      function save(rows, success = { place: 'routes', text: 'saved' }) {
        if (!rows.some(row => row.enabled)) {
          notify({ place: 'routes', error: true, text: 'lastEngine' });
          return;
        }
        return run({ action: 'routes', revision: state.revision, routes: { ...state.routes, [op]: rows } },
          'routes', success);
      }
      function change(value) {
        if (op !== value) {
          select(value);
          notify(null);
        }
      }
      const page = { t, lang, mobile, model, locked, op, expanded, expand, edit, editor, close, sort,
        save, panelId: `${prefix}-keys`, anchor, returnTo, now };
      const noEngine = state && operations.filter(mode => !state.routes[mode].some(row => row.enabled &&
        (!engines.includes(row.id) || state.keys.some(item => item.engine === row.id && item.enabled && !(item.readyAt > now)))));
      return h('section', { className: 'dawn-search', 'aria-label': t('title') },
        h('style', null, css),
        h('div', { className: 'ls-flex' },
          state && h(Tabs, { t, op, change, locked, prefix }),
          (state || !busy) && h('button', { type: 'button', className: 'ls-refresh', disabled: locked,
            onClick: () => run({ action: 'status' }, 'routes', { place: 'routes', text: 'refreshed' }) },
          h(Icon, { name: 'refresh' }), t(state ? 'refresh' : 'retry'))),
        h('div', { className: 'ls-summary' },
          busy?.place === 'routes' || notice?.place === 'routes' ? h(Feedback, { t, model, place: 'routes' }) : state && h('p', null, t('hint'))),
        state && h('div', { role: 'tabpanel', id: `${prefix}-panel`, 'aria-labelledby': `${prefix}-${op}` },
          noEngine.map(mode => h('p', { key: mode, className: 'ls-warning', role: 'status' }, t('unavailableRoute', { op: t(mode) }))),
          h('ol', { ref: sort.list, className: sort.drag ? 'ls-dragging' : undefined, 'aria-label': t('priority') },
            sort.rows.map((row, index) => h(EngineRow, { key: row.id, row, index, page }))),
          h('p', { className: 'ls-privacy' }, t(`${op}Privacy`)),
          h('p', { className: 'ls-privacy' }, t('picker'))));
    }

    const css = `
      .dawn-search {
        --ls-dim: var(--dsw-alias-label-secondary);
        --ls-brand: var(--dsw-alias-brand-primary);
        --ls-line: var(--dsw-alias-border-l1);
        --ls-wash: color-mix(in srgb, var(--dsw-alias-label-primary) 5%, transparent);
        --ls-hover: color-mix(in srgb, var(--dsw-alias-label-primary) 9%, transparent);
        container: dawn-search / inline-size;
        min-width: 0; width: 100%; color: var(--dsw-alias-label-primary); padding-block: 4px 16px;
        font-size: 13px; line-height: 1.55; font-variant-numeric: tabular-nums; overflow-wrap: anywhere;
      }
      .dawn-search *, .dawn-search { box-sizing: border-box }
      .dawn-search :is(ol,ul,li,p) { list-style: none; margin: 0; padding: 0 }
      .dawn-search p { color: var(--ls-dim); font-size: 12px }
      .dawn-search strong { font-weight: 550 }
      .dawn-search svg { display: block; flex-shrink: 0 }
      .dawn-search button {
        display: inline-flex; align-items: center; justify-content: center; gap: 4px; min-height: 30px;
        appearance: none; border: none; background: transparent; border-radius: 8px; padding: 4px 8px;
        font: inherit; color: inherit; cursor: pointer; transition: background-color 120ms;
      }
      .dawn-search :is(button,input,.ls-grip):focus-visible { outline: 2px solid var(--ls-brand); outline-offset: 2px }
      .dawn-search button:is(:disabled,[aria-disabled=true]) { cursor: default }
      .dawn-search button:disabled, .dawn-search .ls-grip[aria-disabled=true] { opacity: .4 }
      .dawn-search .ls-switch[aria-disabled=true] { opacity: .55 }
      .dawn-search .ls-flex, .dawn-search .ls-actions, .dawn-search .ls-tabs {
        display: flex; flex-wrap: wrap; align-items: center; gap: 4px;
      }
      .dawn-search .ls-flex { justify-content: space-between; gap: 6px 10px }
      .dawn-search .ls-end { justify-content: flex-end; margin-top: 8px }
      .dawn-search .ls-tabs { flex-wrap: nowrap; gap: 2px; border-radius: 10px; background: var(--ls-wash); padding: 3px }
      .dawn-search .ls-tabs button { flex: 1 0 auto; padding-inline: 12px; color: var(--ls-dim) }
      .dawn-search .ls-tabs button[aria-selected=true] {
        background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font-weight: 550; box-shadow: 0 1px 4px var(--ls-line);
      }
      .dawn-search .ls-summary { margin: 10px 0 6px; min-height: 24px }
      .dawn-search .ls-engine + .ls-engine, .dawn-search .ls-key { border-block-start: 1px solid var(--ls-line) }
      .dawn-search ol { position: relative; isolation: isolate }
      .dawn-search .ls-engine { display: flow-root }
      .dawn-search .ls-row { display: grid; grid-template-columns: auto 2ch minmax(0,1fr) auto; align-items: center; gap: 6px; padding: 7px 0 }
      .dawn-search .ls-rank { color: var(--ls-dim); font-size: 12px; text-align: center }
      .dawn-search .ls-name { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 2px 10px; text-align: start; padding: 6px; min-height: 36px }
      .dawn-search .ls-name strong { font-size: 14px }
      .dawn-search .ls-info { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; color: var(--ls-dim); font-size: 12px }
      .dawn-search .ls-grip {
        display: grid; place-items: center; width: 30px; height: 36px; color: var(--ls-dim);
        border-radius: 8px; user-select: none; touch-action: none; cursor: grab; scroll-margin-block: 24px;
      }
      .dawn-search .ls-grip[aria-disabled=true] { cursor: default; touch-action: auto }
      .dawn-search .ls-grip[aria-disabled=false]:is(:hover,:focus-visible) { color: var(--ls-brand); background: var(--ls-wash) }
      .dawn-search .ls-dragging { user-select: none }
      .dawn-search .ls-dragging .ls-engine:not(.ls-lifted) { transition: transform 130ms ease-out }
      .dawn-search .ls-lifted {
        position: relative; z-index: 1; transform: translateY(var(--ls-dy)); background: var(--dsw-alias-bg-layer-1);
        border-radius: 10px; box-shadow: 0 0 0 1px var(--ls-brand), 0 5px 15px var(--ls-line);
      }
      .dawn-search .ls-lifted :is(.ls-grip,.ls-rank) { cursor: grabbing; color: var(--ls-brand) }
      .dawn-search .ls-switch { min-width: 40px; padding: 0; touch-action: manipulation }
      .dawn-search .ls-switch span { display: block; width: 36px; height: 20px; padding: 2px; background: color-mix(in srgb, var(--ls-dim) 48%, transparent); border-radius: 10px }
      .dawn-search .ls-switch span::before { content: ''; display: block; width: 16px; height: 16px; border-radius: 50%; background: var(--dsw-alias-bg-base); transition: transform 150ms }
      .dawn-search .ls-switch[aria-checked=true] span { background: var(--ls-brand) }
      .dawn-search .ls-switch[aria-checked=true] span::before { transform: translateX(16px) }
      .dawn-search .ls-panel { background: var(--ls-wash); border-radius: 12px; margin: 0 0 10px; padding: 12px 14px }
      .dawn-search .ls-panel > p { margin: 4px 0 }
      .dawn-search .ls-link { color: var(--ls-brand) }
      .dawn-search .ls-key { margin-top: 10px; padding-top: 10px }
      .dawn-search .ls-key code { font-size: 13px; background: transparent; color: inherit; margin-inline-end: 6px }
      .dawn-search .ls-key .ls-actions { gap: 2px; font-size: 12px }
      .dawn-search .ls-edit { margin-top: 10px; padding: 12px; border-radius: 10px; background: var(--dsw-alias-bg-base) }
      .dawn-search input { width: 100%; display: block; background: transparent; font: inherit; padding: 7px 10px; color: inherit; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l2); margin-block: 8px }
      .dawn-search input::placeholder { color: var(--ls-dim) }
      .dawn-search .ls-primary, .dawn-search .ls-danger { background: var(--dsw-alias-label-primary); color: var(--dsw-alias-bg-base); padding-inline: 14px }
      .dawn-search .ls-feedback { color: var(--ls-dim); margin-block: 6px; font-size: 12px }
      .dawn-search progress { display: block; height: 4px; margin-block-start: 2px; width: 100%; accent-color: var(--ls-brand) }
      .dawn-search .ls-privacy { padding-top: 12px }
      .dawn-search .ls-warning { color: var(--dsw-alias-state-warn-primary) }
      .dawn-search .ls-ok { color: var(--dsw-alias-state-success-primary) }
      .dawn-search .ls-feedback[role=alert], .dawn-search .ls-remove { color: var(--dsw-alias-state-error-primary) }
      .dawn-search .ls-danger { background: var(--dsw-alias-state-error-primary) }
      @media (hover: hover) {
        .dawn-search button:enabled:not([aria-disabled=true]):not(.ls-switch):hover { box-shadow: inset 0 0 0 40px var(--ls-hover) }
      }
      .dawn-search button:enabled:not([aria-disabled=true]):active { opacity: .75 }
      @container dawn-search (max-width: 440px) {
        .dawn-search .ls-row { gap: 4px }
        .dawn-search .ls-name { flex-direction: column; align-items: flex-start; justify-content: center; padding-inline: 3px }
        .dawn-search .ls-tabs button { padding-inline: 8px }
        .dawn-search .ls-panel { padding: 10px }
        .dawn-search .ls-key .ls-actions { flex-wrap: wrap }
      }
      @container dawn-search (max-width: 330px) {
        .dawn-search .ls-tabs button svg, .dawn-search .ls-rank { display: none }
        .dawn-search .ls-row { grid-template-columns: auto minmax(0,1fr) auto }
        .dawn-search .ls-refresh { padding-inline: 2px }
      }
      @media (pointer: coarse) {
        .dawn-search button { min-height: 44px }
        .dawn-search .ls-grip { width: 44px; height: 44px }
        .dawn-search .ls-switch { min-width: 44px }
        .dawn-search input { font-size: 16px }
      }
      @media (prefers-reduced-motion: reduce) {
        .dawn-search button, .dawn-search .ls-switch span::before, .dawn-search .ls-dragging .ls-engine:not(.ls-lifted) { transition: none }
      }
    `;

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        const dictionary = column => Object.fromEntries(Object.entries(copy).map(([key, pair]) => [key, pair[column]]));
        ctx.effect(() => ctx.locale.register(namespace, { zh: dictionary(0), en: dictionary(1) }));
        const name = 'plugins.bundle.config';
        ctx.slots.inject(name, () => ctx.slots.register({ name, key: '@dawn2766/dsh-plugin-search', locale: namespace },
          props => h(Page, { t: props.t, useMobile: props.useMobile, lang: ctx.locale.getLocale().active })));
      },
    };
  },
});
