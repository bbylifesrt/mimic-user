(function () {
  const PLUGIN_ID = "dev.bbylifesrt.mimic-user";
  let targetUserId = null;
  let unsubscribeFlux = null;
  let unregisterCommand = null;

  const api =
    (typeof window !== "undefined" && window.unbound && window.unbound.api) ||
    (typeof globalThis !== "undefined" && globalThis.unbound && globalThis.unbound.api) ||
    null;

  const log = (msg) => {
    if (typeof logger !== "undefined" && logger && typeof logger.log === "function") {
      logger.log(`[${PLUGIN_ID}] ${msg}`);
    } else {
      console.log(`[${PLUGIN_ID}] ${msg}`);
    }
  };

  const getDispatcher = () => {
    if (api && api.flux && api.flux.dispatch) return api.flux;
    if (api && api.metro && typeof api.metro.findByProps === "function") {
      return api.metro.findByProps("dispatch", "subscribe");
    }
    return null;
  };

  const getMessageSender = () => {
    if (api && api.metro && api.metro.api && api.metro.api.Messages) {
      return api.metro.api.Messages;
    }
    if (api && api.metro && typeof api.metro.findByProps === "function") {
      return api.metro.findByProps("sendMessage", "receiveMessage");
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
        log(`Failed to send message: ${err && err.message ? err.message : err}`);
      }
    }
  };

  const onMessageCreate = (event) => {
    if (!targetUserId || !event || event.optimistic) return;

    const msg = event.message;
    const authorId = msg && msg.author && msg.author.id;
    const channelId = event.channelId || (msg && msg.channel_id);
    const content = msg && typeof msg.content === "string" ? msg.content : "";

    if (authorId === targetUserId && content.length > 0) {
      sendExactMessage(channelId, content);
    }
  };

  const attachListener = () => {
    if (unsubscribeFlux) return;
    const dispatcher = getDispatcher();
    if (!dispatcher) {
      log("Flux dispatcher not found.");
      return;
    }

    if (typeof dispatcher.subscribe === "function") {
      dispatcher.subscribe("MESSAGE_CREATE", onMessageCreate);
      unsubscribeFlux = () => {
        if (typeof dispatcher.unsubscribe === "function") {
          dispatcher.unsubscribe("MESSAGE_CREATE", onMessageCreate);
        }
      };
    }
  };

  const detachListener = () => {
    if (typeof unsubscribeFlux === "function") {
      unsubscribeFlux();
      unsubscribeFlux = null;
    }
  };

  const registerMimicCommand = () => {
    const commandsApi = api && api.commands;
    if (!commandsApi) {
      log("Commands API not available on Unbound global.");
      return;
    }

    const commandDef = {
      mimic: {
        description: "Mimic a user's messages in the same channel, or stop when omitted.",
        options: [
          {
            name: "user",
            description: "Target user to repeat word for word (leave blank to stop)",
            type: 6,
            required: false
          }
        ],
        execute: (args) => {
          const rawUser = args && (args.user !== undefined ? args.user : args[0]);
          const userId =
            typeof rawUser === "string"
              ? rawUser
              : rawUser && typeof rawUser === "object" && rawUser.id
                ? String(rawUser.id)
                : null;

          if (!userId) {
            targetUserId = null;
            detachListener();
            return { content: "Stopped mimicking." };
          }

          targetUserId = userId;
          attachListener();
          return { content: `Now mimicking user ID ${targetUserId}.` };
        }
      }
    };

    if (typeof commandsApi.createCommands === "function") {
      const handle = commandsApi.createCommands(PLUGIN_ID);
      if (handle && typeof handle.register === "function") {
        unregisterCommand = handle.register(commandDef);
        return;
      }
    }

    if (typeof commandsApi.register === "function") {
      unregisterCommand = commandsApi.register(commandDef);
    }
  };

  const start = () => {
    registerMimicCommand();
    log("Plugin started.");
  };

  const stop = () => {
    targetUserId = null;
    detachListener();
    if (typeof unregisterCommand === "function") {
      unregisterCommand();
      unregisterCommand = null;
    }
    log("Plugin stopped.");
  };

  if (typeof globalThis !== "undefined") {
    globalThis.start = start;
    globalThis.stop = stop;
  }
})();
