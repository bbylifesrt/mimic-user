(function () {
  const PLUGIN_ID = "dev.bbylifesrt.mimic-user";
  let targetUserId = null;
  let unsubscribeFlux = null;
  let unregisterCommand = null;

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
      return metro.findByProps("sendMessage", "receiveMessage");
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

  const sendExactMessage = (channelId, content) => {
    if (!channelId || typeof content !== "string" || content.length === 0) return;
    const messagesModule = getMessageActions();
    if (!messagesModule || typeof messagesModule.sendMessage !== "function") return;

    const payload = {
      content: content,
      tts: false,
      invalidEmojis: [],
      validNonShortcutEmojis: []
    };
    const extra = {
      nonce: String(Date.now()) + String(Math.floor(Math.random() * 100000))
    };

    try {
      const res = messagesModule.sendMessage(channelId, payload, true, extra);
      if (res && typeof res.catch === "function") {
        res.catch(() => {
          try {
            messagesModule.sendMessage(channelId, payload);
          } catch (e2) {}
        });
      }
    } catch (e) {
      try {
        messagesModule.sendMessage(channelId, payload);
      } catch (e2) {}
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
    const msg = event.message;
    if (!msg) return;

    const authorId = msg.author && msg.author.id ? String(msg.author.id) : null;
    const channelId = String(event.channelId || msg.channel_id || "");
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

  const executeMimic = (args) => {
    let userId = null;
    if (Array.isArray(args)) {
      const userOpt = args.find((a) => a && a.name === "user") || args[0];
      userId = userOpt && (userOpt.value || userOpt.id || (typeof userOpt === "string" ? userOpt : null));
    } else if (args && typeof args === "object") {
      const raw = args.user !== undefined ? args.user : args[0];
      userId = typeof raw === "string" ? raw : raw && raw.id ? String(raw.id) : null;
    }

    if (!userId) {
      targetUserId = null;
      return { content: "Stopped mimicking." };
    }

    targetUserId = String(userId);
    return { content: `Now mimicking user ID ${targetUserId}.` };
  };

  const registerSlashCommand = () => {
    if (typeof unregisterCommand === "function") return;
    const ub = getUnbound();
    const commandsApi = (ub && ub.api && ub.api.commands) || (ub && ub.commands);
    if (!commandsApi) return;

    const cmd = {
      name: "mimic",
      displayName: "mimic",
      description: "Mimic a user's messages in the same channel, or stop when omitted.",
      displayDescription: "Mimic a user's messages in the same channel, or stop when omitted.",
      type: 1,
      inputType: 1,
      options: [
        {
          name: "user",
          displayName: "user",
          description: "Target user to repeat word for word (leave blank to stop)",
          displayDescription: "Target user to repeat word for word (leave blank to stop)",
          type: 6,
          required: false
        }
      ],
      execute: executeMimic
    };

    try {
      if (typeof commandsApi.registerCommands === "function") {
        unregisterCommand = commandsApi.registerCommands(PLUGIN_ID, [cmd]);
      } else if (typeof commandsApi.registerCommand === "function") {
        unregisterCommand = commandsApi.registerCommand(cmd);
      } else if (typeof commandsApi.createCommands === "function") {
        const handle = commandsApi.createCommands(PLUGIN_ID);
        if (handle && typeof handle.register === "function") {
          unregisterCommand = handle.register([cmd]);
        }
      } else if (typeof commandsApi.register === "function") {
        unregisterCommand = commandsApi.register([cmd]);
      }
    } catch (e) {}
  };

  const start = () => {
    attachListener();
    registerSlashCommand();
  };

  const stop = () => {
    targetUserId = null;
    detachListener();
    if (typeof unregisterCommand === "function") {
      unregisterCommand();
      unregisterCommand = null;
    }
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
