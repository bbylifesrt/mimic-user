(function () {
  const PLUGIN_ID = "dev.bbylifesrt.mimic-user";
  let targetUserId = null;
  let unsubscribeFlux = null;

  const getUnbound = () =>
    (typeof window !== "undefined" && window.unbound) ||
    (typeof globalThis !== "undefined" && globalThis.unbound) ||
    null;

  const getMetro = () => {
    const ub = getUnbound();
    return (ub && ub.api && ub.api.metro) || (ub && ub.metro) || null;
  };

  const getDispatcher = () => {
    const ub = getUnbound();
    const api = ub && ub.api;
    if (api && api.flux && typeof api.flux.subscribe === "function") return api.flux;
    const metro = getMetro();
    if (metro && typeof metro.findByProps === "function") {
      return metro.findByProps("dispatch", "subscribe");
    }
    return null;
  };

  const getMessageActions = () => {
    const metro = getMetro();
    if (metro && metro.api && metro.api.Messages) return metro.api.Messages;
    if (metro && typeof metro.findByProps === "function") {
      return (
        metro.findByProps("sendMessage", "receiveMessage") ||
        metro.findByProps("sendMessage", "deleteMessage") ||
        metro.findByProps("sendMessage")
      );
    }
    return null;
  };

  const getCurrentUserId = () => {
    const metro = getMetro();
    if (metro && typeof metro.findByProps === "function") {
      const userStore = metro.findByProps("getCurrentUser");
      const me = userStore && typeof userStore.getCurrentUser === "function" ? userStore.getCurrentUser() : null;
      if (me && me.id) return String(me.id);
    }
    return null;
  };

  const sendBotNotice = (channelId, text) => {
    const messagesModule = getMessageActions();
    if (messagesModule && typeof messagesModule.sendBotMessage === "function" && channelId) {
      try {
        messagesModule.sendBotMessage(channelId, text);
      } catch (e) {}
    }
  };

  const sendExactMessage = async (channelId, content) => {
    if (!channelId || typeof content !== "string" || content.length === 0) return;
    const messagesModule = getMessageActions();
    if (!messagesModule || typeof messagesModule.sendMessage !== "function") {
      sendBotNotice(channelId, "[Mimic] Error: sendMessage module not found.");
      return;
    }

    const nonce = String(Date.now()) + String(Math.floor(Math.random() * 100000));
    const basicPayload = { content: content };
    const fullPayload = {
      content: content,
      tts: false,
      invalidEmojis: [],
      validNonShortcutEmojis: []
    };

    try {
      await messagesModule.sendMessage(channelId, basicPayload);
      return;
    } catch (err1) {
      try {
        await messagesModule.sendMessage(channelId, fullPayload, undefined, { nonce });
        return;
      } catch (err2) {
        try {
          await messagesModule.sendMessage(channelId, fullPayload, true, { nonce });
          return;
        } catch (err3) {
          const reason = (err3 && err3.message) || (err2 && err2.message) || (err1 && err1.message) || String(err3);
          sendBotNotice(channelId, `[Mimic] Send failed: ${reason}`);
        }
      }
    }
  };

  const deleteMessageSafe = (channelId, messageId) => {
    const messagesModule = getMessageActions();
    if (messagesModule && typeof messagesModule.deleteMessage === "function" && channelId && messageId) {
      try {
        messagesModule.deleteMessage(channelId, messageId);
      } catch (e) {}
    }
  };

  const extractTargetId = (msg, content) => {
    if (msg && Array.isArray(msg.mentions) && msg.mentions.length > 0 && msg.mentions[0] && msg.mentions[0].id) {
      return String(msg.mentions[0].id);
    }
    const mentionMatch = content.match(/<@!?(\d+)>/);
    if (mentionMatch && mentionMatch[1]) {
      return String(mentionMatch[1]);
    }
    const rawIdMatch = content.match(/^\.mimic\s+(\d{15,22})\s*$/);
    if (rawIdMatch && rawIdMatch[1]) {
      return String(rawIdMatch[1]);
    }
    return null;
  };

  const onMessageCreate = (event) => {
    if (!event) return;
    const msg = event.message || event;
    if (!msg) return;

    const authorObj = msg.author || {};
    const authorId = authorObj.id ? String(authorObj.id) : null;
    const channelId = String(event.channelId || msg.channel_id || msg.channelId || "");
    const content = typeof msg.content === "string" ? msg.content : "";
    const trimmed = content.trim();
    const myId = getCurrentUserId();

    if (myId && authorId === myId && trimmed.startsWith(".mimic")) {
      if (event.optimistic) return;
      const extracted = extractTargetId(msg, trimmed);
      if (extracted) {
        targetUserId = extracted;
        sendBotNotice(channelId, `Mimic enabled for user ID ${targetUserId}.`);
      } else {
        targetUserId = null;
        sendBotNotice(channelId, "Mimic stopped.");
      }
      deleteMessageSafe(channelId, msg.id);
      return;
    }

    if (event.optimistic) return;
    if (targetUserId && authorId === targetUserId && content.length > 0) {
      sendExactMessage(channelId, content);
    }
  };

  const attachListener = () => {
    if (unsubscribeFlux) return;
    const dispatcher = getDispatcher();
    if (!dispatcher || typeof dispatcher.subscribe !== "function") return;
    dispatcher.subscribe("MESSAGE_CREATE", onMessageCreate);
    unsubscribeFlux = () => {
      if (typeof dispatcher.unsubscribe === "function") {
        dispatcher.unsubscribe("MESSAGE_CREATE", onMessageCreate);
      }
    };
  };

  const detachListener = () => {
    if (typeof unsubscribeFlux === "function") {
      unsubscribeFlux();
      unsubscribeFlux = null;
    }
  };

  const start = () => {
    attachListener();
  };

  const stop = () => {
    targetUserId = null;
    detachListener();
  };

  const pluginExports = {
    start,
    stop,
    onLoad: start,
    onUnload: stop
  };

  if (typeof globalThis !== "undefined") {
    globalThis.start = start;
    globalThis.stop = stop;
    globalThis.onLoad = start;
    globalThis.onUnload = stop;
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = pluginExports;
  }

  start();
})();
