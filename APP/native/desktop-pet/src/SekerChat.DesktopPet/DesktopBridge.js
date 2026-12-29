/* global window, location, history, PopStateEvent, URL, fetch, AbortController, setTimeout, clearTimeout, queueMicrotask */
(() => {
  const expectedOrigin = '__SEKERCHAT_ORIGIN__';
  if (
    location.origin !== expectedOrigin ||
    window.top !== window ||
    !window.chrome?.webview ||
    window.sekerDesktop
  )
    return;

  const post = (message) => window.chrome.webview.postMessage(message);
  let userId = null;
  let navigate = null;
  let managed = false;
  let latest = null;
  let flushTimer;
  const pending = new Map();
  const legacyInbox = new Map();

  function reset() {
    userId = null;
    latest = null;
    pending.clear();
    legacyInbox.clear();
    clearTimeout(flushTimer);
    flushTimer = undefined;
    post({ kind: 'auth', authenticated: false });
  }

  function scheduleFlush() {
    // One bounded window, even under sustained traffic. The list owns unread counts.
    flushTimer ??= setTimeout(() => {
      flushTimer = undefined;
      if (!latest) return;
      const messages = [];
      for (const [key, entry] of pending) {
        if (!latest.ids.has(entry.message.groupId) && Date.now() < entry.expires) continue;
        pending.delete(key);
        if (latest.ids.has(entry.message.groupId)) messages.push(entry.message);
      }
      post({ kind: 'snapshot', ...latest.snapshot, messages, silent: !managed });
    }, 450);
  }

  function snapshot(user, isDnd, groups) {
    if (!user.id || user.id !== userId) return;
    latest = {
      ids: new Set(groups.map((group) => group.id)),
      snapshot: { user, isDnd, groups: groups.filter((group) => group.unreadCount > 0) },
    };
    scheduleFlush();
  }

  function enqueue(message, queue = pending) {
    if (!message.messageId || !message.groupId || message.senderId === userId) return;
    const key = JSON.stringify([message.groupId, message.messageId]);
    if (queue.size >= 2000) queue.delete(queue.keys().next().value);
    queue.set(key, { message, expires: Date.now() + 15000 });
  }

  window.sekerDesktop = Object.freeze({
    version: 1,
    attach(id, open) {
      managed = true;
      stopLegacy();
      if (userId !== id) reset();
      userId = id;
      navigate = open;
      return () => {
        if (navigate !== open) return;
        navigate = null;
        queueMicrotask(() => {
          if (!navigate) reset();
        });
      };
    },
    connection(id, state) {
      if (userId !== id) return;
      if (state === 'expired') reset();
      else post({ kind: 'connection', connected: state === 'online' });
    },
    snapshot,
    notify(id, message) {
      if (!managed || userId !== id) return false;
      enqueue(message);
      scheduleFlush();
      return true;
    },
  });

  window.chrome.webview.addEventListener('message', ({ data }) => {
    if (
      data?.kind !== 'open' ||
      !userId ||
      data.userId !== userId ||
      typeof data.groupId !== 'string' ||
      !data.groupId ||
      !latest?.ids.has(data.groupId)
    )
      return;
    const path = '/' + (data.isDM ? 'dm' : 'groups') + '/' + encodeURIComponent(data.groupId);
    if (navigate) navigate(path);
    else if (!managed && location.pathname !== path) {
      // Older BrowserRouter builds listen for history traversal.
      history.pushState({ idx: (history.state?.idx ?? 0) + 1 }, '', path);
      window.dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
    }
  });

  // Compatibility with web releases that predate attach(). Never open a second socket.
  const NativeSocket = window.WebSocket;
  let activeSocket;
  let request;
  let syncTimer;
  let dirty = false;
  let retryDelay = 0;
  function cancelSync() {
    clearTimeout(syncTimer);
    syncTimer = undefined;
    request?.abort();
    request = undefined;
    dirty = false;
    retryDelay = 0;
  }
  function stopLegacy() {
    if (window.WebSocket === LegacySocket) window.WebSocket = NativeSocket;
    cancelSync();
    activeSocket = undefined;
  }

  function scheduleSync(delay = 300) {
    if (managed) return;
    if (request) dirty = true;
    else syncTimer ??= setTimeout(sync, delay);
  }

  async function sync() {
    syncTimer = undefined;
    // Only consume events that preceded this read. Later events need the next snapshot.
    const batch = new Map(legacyInbox);
    const controller = new AbortController();
    request = controller;
    const timeout = setTimeout(() => controller.abort(), 15000);
    const options = { credentials: 'include', signal: controller.signal };
    try {
      const userResponse = await fetch('/api/users/me', options);
      if (controller.signal.aborted || managed) return;
      if (userResponse.status === 401 || userResponse.status === 403) return reset();
      if (!userResponse.ok) throw new Error('无法同步登录状态');
      const user = await userResponse.json();
      if (controller.signal.aborted || managed) return;
      const groupsResponse = await fetch(
        '/api/workspace/bootstrap?view=summary&includeMessages=false',
        options,
      );
      if (controller.signal.aborted || managed) return;
      if (groupsResponse.status === 401 || groupsResponse.status === 403) return reset();
      if (!groupsResponse.ok) throw new Error('无法同步会话摘要');
      const { groups, dms } = await groupsResponse.json();
      if (controller.signal.aborted || managed) return;
      retryDelay = 0;
      if (userId && user.id !== userId) reset();
      userId = user.id;
      for (const [key, value] of batch) {
        if (legacyInbox.get(key) !== value) continue;
        legacyInbox.delete(key);
        pending.set(key, value);
      }
      snapshot(
        { id: user.id, email: user.email, displayName: user.displayName },
        Date.parse(user.dndUntil) > Date.now(),
        [...groups, ...dms.map((dm) => ({ ...dm, isDM: true }))].map(
          ({ id, name, unreadCount, notificationsMuted, isDM, updatedAt }) => ({
            id,
            name,
            unreadCount,
            notificationsMuted,
            isDM,
            updatedAt,
          }),
        ),
      );
    } catch (error) {
      if (request !== controller || managed) return;
      if (!retryDelay) post({ kind: 'bridge_error', message: String(error) });
      retryDelay = Math.min(60000, retryDelay ? retryDelay * 2 : 5000);
      dirty = Boolean(activeSocket);
    } finally {
      clearTimeout(timeout);
      if (request === controller) {
        request = undefined;
        if (dirty && !managed) {
          dirty = false;
          scheduleSync(retryDelay || 300);
        }
      }
    }
  }

  class LegacySocket extends NativeSocket {
    constructor(...args) {
      super(...args);
      const url = new URL(args[0], location.href);
      if (managed || url.host !== location.host || url.pathname !== '/realtime') return;
      cancelSync();
      activeSocket = this;
      this.addEventListener('open', () => {
        if (activeSocket !== this) return;
        post({ kind: 'connection', connected: true });
        scheduleSync(100);
      });
      this.addEventListener('close', (event) => {
        if (activeSocket !== this) return;
        activeSocket = undefined;
        post({ kind: 'connection', connected: false });
        if (event.code === 4401) {
          cancelSync();
          reset();
        } else {
          scheduleSync();
        }
      });
      this.addEventListener('message', ({ data }) => {
        if (activeSocket !== this) return;
        let event;
        try {
          event = JSON.parse(data);
        } catch {
          return;
        }
        const payload = event?.payload;
        if (event?.type === 'message.created.v1' && payload) {
          enqueue(
            {
              groupId: event.groupId,
              messageId: payload.id,
              senderId: payload.senderId,
              messageType: payload.type,
              mentionedUserIds: payload.mentionedUserIds,
              replySenderId: payload.replyTo?.senderId,
              text: payload.text?.slice(0, 80),
              senderName: payload.sender?.displayName ?? payload.sender?.email,
            },
            legacyInbox,
          );
        } else if (
          event?.type !== 'group.updated.v1' &&
          event?.type !== 'message.read-cursor.changed.v1' &&
          !(event?.type === 'presence.changed.v1' && payload?.userId === userId)
        )
          return;
        scheduleSync();
      });
    }
  }
  window.WebSocket = LegacySocket;
  window.addEventListener('load', () => {
    if (!activeSocket) scheduleSync(1200);
  });
  window.addEventListener('online', () => scheduleSync(100));
  window.addEventListener('pagehide', stopLegacy);
})();
