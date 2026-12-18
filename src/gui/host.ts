// Host modules are provided to the desktop plugin VM through CommonJS
// `require`. Keeping the two requires here makes them stay external to the
// rollup build and gives the rest of the desktop half typed access to them.
declare const require: (id: string) => unknown

export const plugin = require("@opencode/plugin") as PluginLibrary
export const ui = require("@opencode/ui") as UiLibrary
