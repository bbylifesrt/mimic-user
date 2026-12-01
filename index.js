(function () {
  const PLUGIN_ID = "dev.bbylifesrt.mimic-user";
  let targetUserId = null;
  let unsubscribeFlux = null;
  let unregisterCommand = null;

  const getUnbound = () =>
    (typeof window !== "undefined" && window.unbound) ||
    (typeof globalThis !== "undefined" && globalThis.unbound) ||
    null;

  const log = (msg) => {
    const ub = getUnbound();
    if (ub && ub.logger && typeof ub.logger.log === "function") {
      ub.logger.log(`[${PLUGIN_ID}] ${msg}`);
    } else {
      console.log(`[${PLUGIN_ID}] ${msg}`);
    }
  };

  const getDispatcher = () => {
    const ub = getUnbound();
    const api = ub && ub.api;
    if (api && api.flux && typeof api.flux.subscribe === "function") return api.flux;
    if (api && api.metro && typeof api.metro.findByProps === "function") {
      return api.metro.findByProps("dispatch", "subscribe");
    }
    return null;
  };

  const getMessageSender = () => {
    const ub = getUnbound();
    const api = ub && ub.api;
    if (api && api.metro && api.metro.api && api.metro.api.Messages) {
      return api.metro.api.Messages;
    }
    if (api && api.metro && typeof api.metro.findByProps === "function") {
      return api.metro.findByProps("sendMessage", "receiveMessage");
    }
    return null;
  };

  const getCurrentUserId = () => {
    const ub = getUnbound();
    const api = ub && ub.api;
    if (api && api.metro && typeof api.metro.findByProps === "function") {
      const userStore = api.metro.findByProps("getCurrentUser");
      const me = userStore && typeof userStore.getCurrentUser === "function" ? userStore.getCurrentUser() : null;
      if (me && me.id) return String(me.id);
    }
    return null;
  };

  const sendExactMessage = (channelId, content) => {
    if (!channelId || typeof content !== "string" || content.length === 0) return;
    const messagesModule = getMessageSender();
    if (messagesModule && typeof messagesModule.sendMessage === "function") {
      try {
        messagesModule.sendMessage(
          channelId,
          { content: content },
          undefined,
          { nonce: `${Date.now()}${Math.floor(Math.random() * 1000)}` }
        );
      } catch (err) {
        log(`Send error: ${err && err.message ? err.message : err}`);
      }
    }
  };

  const onMessageCreate = (event) => {
    if (!event || event.optimistic) return;
    const msg = event.message;
    const authorId = msg && msg.author && msg.author.id ? String(msg.author.id) : null;
    const channelId = event.channelId || (msg && msg.channel_id);
    const content = msg && typeof msg.content === "string" ? msg.content : "";
    const myId = getCurrentUserId();

    if (myId && authorId === myId && content.trim().startsWith(".mimic")) {
      const match = content.match(/^\\.mimic\\s+<@!?(\\d+)>/);
      if (match && match[1]) {
        targetUserId = match[1];
        log(`Mimic enabled for ${targetUserId}`);
      } else if (content.trim() === ".mimic") {
        targetUserId = null;
        log("Mimic stopped.");
      }
      return;
    }

    if (targetUserId && authorId === targetUserId && content.length > 0) {
      sendExactMessage(channelId, content);
    }
  };

  const attachListener = () => {
    if (unsubscribeFlux) return;
    const dispatcher = getDispatcher();
    if (!dispatcher || typeof dispatcher.subscribe !== "function") {
      log("Flux dispatcher not found.");
      return;
    }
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

  const registerMimicCommand = () => {
    if (typeof unregisterCommand === "function") return;
    const ub = getUnbound();
    log(`Unbound keys: ${ub ? Object.keys(ub).join(", ") : "none"}`);
    if (ub && ub.api) {
      log(`Unbound.api keys: ${Object.keys(ub.api).join(", ")}`);
    }

    const commandsApi = (ub && ub.api && ub.api.commands) || (ub && ub.commands);
    if (!commandsApi) {
      log("Commands API not found on window.unbound.");
      return;
    }
    log(`Commands API keys: ${Object.keys(commandsApi).join(", ")}`);

    const commandObj = {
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
        unregisterCommand = commandsApi.registerCommands(PLUGIN_ID, [commandObj]);
      } else if (typeof commandsApi.registerCommand === "function") {
        unregisterCommand = commandsApi.registerCommand(commandObj);
      } else if (typeof commandsApi.createCommands === "function") {
        const handle = commandsApi.createCommands(PLUGIN_ID);
        if (handle && typeof handle.register === "function") {
          unregisterCommand = handle.register([commandObj]);
        }
      } else if (typeof commandsApi.register === "function") {
        unregisterCommand = commandsApi.register([commandObj]);
      }
    } catch (err) {
      log(`Command registration failed: ${err && err.message ? err.message : err}`);
    }
  };

  const start = () => {
    attachListener();
    registerMimicCommand();
    log("Mimic User started.");
  };

  const stop = () => {
    targetUserId = null;
    detachListener();
    if (typeof unregisterCommand === "function") {
      unregisterCommand();
      unregisterCommand = null;
    }
  };

  if (typeof globalThis !== "undefined") {
    globalThis.start = start;
    globalThis.stop = stop;
  }

  start();
})();
