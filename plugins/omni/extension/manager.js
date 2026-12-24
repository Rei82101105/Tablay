// Each page gets its own isolated world. Consecutive clicks share one start.
globalThis.omniOpenManager ??= async page => {
    if (globalThis.omniManager) return globalThis.omniManager;
    const pending = startManager(page);
    globalThis.omniManager = pending;
    try {
        const opened = await pending;
        if (!opened) delete globalThis.omniManager;
        return opened;
    } catch (error) {
        delete globalThis.omniManager;
        throw error;
    }
};
