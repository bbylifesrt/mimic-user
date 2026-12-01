(function () {
  const PLUGIN_ID = "dev.bbylifesrt.mimic-user";
  const targetUserIds = new Set();
  const seenMessageIds = new Set();
  const MAX_SEEN_IDS = 500;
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

  const markMessageSeen = (messageId) => {
    if (!messageId) return false;
    const key = String(messageId);
    if (seenMessageIds.has(key)) return true;
    seenMessageIds.add(key);
    if (seenMessageIds.size > MAX_SEEN_IDS) {
      const oldest = seenMessageIds.values().next().value;
      seenMessageIds.delete(oldest);
    }
    return false;
  };

  const sendBotNotice = (channelId, text) => {
    const messagesModule = getMessageActions();
    if (messagesModule && typeof messagesModule.sendBotMessage === "function" && channelId) {
      try {
        messagesModule.sendBotMessage(channelId, text);
      } catch (e) {}
    }
  };

  const sendHelpNotice = (channelId) => {
    const helpText = [
      "**Mimic User Commands:**",
      "• `.mimic @user1 @user2` — Add one or more users (or user IDs) to mimic",
      "• `.unmimic @user1` (or `.mimic remove @user1`) — Stop mimicking specific user(s)",
      "• `.mimic list` — Show active mimicked user IDs",
      "• `.mimic` (or `.mimic clear`) — Stop mimicking everyone",
      "• `.mimic help` — Show this command list"
    ].join("\n");
    sendBotNotice(channelId, helpText);
  };

  const sendExactMessage = async (channelId, content) => {
    if (!channelId || typeof content !== "string" || content.length === 0) return;
    const messagesModule = getMessageActions();
    if (!messagesModule || typeof messagesModule.sendMessage !== "function") return;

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
    } catch (err1) {}

    try {
      await messagesModule.sendMessage(channelId, fullPayload, undefined, { nonce });
      return;
    } catch (err2) {}

    try {
      await messagesModule.sendMessage(channelId, fullPayload, true, { nonce });
    } catch (err3) {}
  };

  const deleteMessageSafe = (channelId, messageId) => {
    const messagesModule = getMessageActions();
    if (messagesModule && typeof messagesModule.deleteMessage === "function" && channelId && messageId) {
      try {
        messagesModule.deleteMessage(channelId, messageId);
      } catch (e) {}
    }
  };

  const extractAllTargetIds = (msg, content) => {
    const found = new Set();

    if (msg && Array.isArray(msg.mentions)) {
      for (const m of msg.mentions) {
        if (m && m.id) found.add(String(m.id));
      }
    }

    const mentionRegex = /<@!?(\d+)>/g;
    let match;
    while ((match = mentionRegex.exec(content)) !== null) {
      if (match[1]) found.add(String(match[1]));
    }

    const withoutCommand = content.replace(/^\.(?:un)?mimic\b/i, "").replace(/<@!?\d+>/g, " ");
    const idRegex = /\b(\d{15,22})\b/g;
    while ((match = idRegex.exec(withoutCommand)) !== null) {
      if (match[1]) found.add(String(match[1]));
    }

    return Array.from(found);
  };

  const onMessageCreate = (event) => {
    if (!event || event.optimistic) return;
    const msg = event.message || event;
    if (!msg) return;

    const authorObj = msg.author || {};
    const authorId = authorObj.id ? String(authorObj.id) : null;
    const channelId = String(event.channelId || msg.channel_id || msg.channelId || "");
    const content = typeof msg.content === "string" ? msg.content : "";
    const trimmed = content.trim();
    const lower = trimmed.toLowerCase();
    const myId = getCurrentUserId();

    if (myId && authorId === myId && (lower === ".unmimic" || lower.startsWith(".unmimic "))) {
      if (msg.id && markMessageSeen(msg.id)) return;
      const ids = extractAllTargetIds(msg, trimmed);
      if (ids.length > 0) {
        for (const id of ids) targetUserIds.delete(id);
        sendBotNotice(
          channelId,
          `Removed ${ids.join(", ")}. Active targets (${targetUserIds.size}): ${targetUserIds.size ? Array.from(targetUserIds).join(", ") : "none"}.`
        );
      } else {
        targetUserIds.clear();
        sendBotNotice(channelId, "Mimic stopped for all users.");
      }
      deleteMessageSafe(channelId, msg.id);
      return;
    }

    if (myId && authorId === myId && (lower === ".mimic" || lower.startsWith(".mimic "))) {
      if (msg.id && markMessageSeen(msg.id)) return;
      const argText = trimmed.slice(6).trim();
      const argLower = argText.toLowerCase();

      if (argLower === "help" || argLower === "commands" || argLower === "?") {
        sendHelpNotice(channelId);
        deleteMessageSafe(channelId, msg.id);
        return;
      }

      if (!argText || argLower === "clear" || argLower === "stop") {
        targetUserIds.clear();
        sendBotNotice(channelId, "Mimic stopped for all users.");
        deleteMessageSafe(channelId, msg.id);
        return;
      }

      if (argLower === "list") {
        sendBotNotice(
          channelId,
          targetUserIds.size
            ? `Currently mimicking (${targetUserIds.size}): ${Array.from(targetUserIds).join(", ")}`
            : "Not currently mimicking anyone."
        );
        deleteMessageSafe(channelId, msg.id);
        return;
      }

      const ids = extractAllTargetIds(msg, trimmed);
      if (ids.length > 0) {
        const isRemoving = /^(remove|stop|del|delete)\b/i.test(argText);
        if (isRemoving) {
          for (const id of ids) targetUserIds.delete(id);
          sendBotNotice(
            channelId,
            `Removed ${ids.join(", ")}. Active targets (${targetUserIds.size}): ${targetUserIds.size ? Array.from(targetUserIds).join(", ") : "none"}.`
          );
        } else {
          for (const id of ids) {
            if (id !== myId) targetUserIds.add(id);
          }
          sendBotNotice(
            channelId,
            `Mimicking (${targetUserIds.size}): ${Array.from(targetUserIds).join(", ")}`
          );
        }
      } else {
        targetUserIds.clear();
        sendBotNotice(channelId, "Mimic stopped for all users.");
      }

      deleteMessageSafe(channelId, msg.id);
      return;
    }

    if (authorId && authorId !== myId && targetUserIds.has(authorId) && content.length > 0) {
      if (msg.id && markMessageSeen(msg.id)) return;
      sendExactMessage(channelId, content);
    }
  };

  const detachListener = () => {
    if (typeof unsubscribeFlux === "function") {
      try {
        unsubscribeFlux();
      } catch (e) {}
      unsubscribeFlux = null;
    }
  };

  const attachListener = () => {
    detachListener();
    const dispatcher = getDispatcher();
    if (!dispatcher || typeof dispatcher.subscribe !== "function") return;
    dispatcher.subscribe("MESSAGE_CREATE", onMessageCreate);
    unsubscribeFlux = () => {
      if (typeof dispatcher.unsubscribe === "function") {
        dispatcher.unsubscribe("MESSAGE_CREATE", onMessageCreate);
      }
    };
  };

  const start = () => {
    attachListener();
  };

  const stop = () => {
    targetUserIds.clear();
    seenMessageIds.clear();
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
