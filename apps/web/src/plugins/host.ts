/**
 * Frontend Plugin Host skeleton (Plugin API v0.1).
 * Phase 1 built-in frontend plugins are statically bundled and activated per /api/v1/plugins.
 */

export interface FrontendPluginContext {
  readonly pluginId: string;
  registerCommand(id: string, handler: () => void): void;
}

export interface ArcEdaFrontendPlugin {
  readonly id: string;
  activate(ctx: FrontendPluginContext): void | Promise<void>;
  deactivate?(): void | Promise<void>;
}

export class FrontendPluginHost {
  readonly commands = new Map<string, () => void>();
  readonly activePlugins = new Set<string>();

  async activateAll(plugins: ArcEdaFrontendPlugin[], enabledIds?: Set<string>): Promise<void> {
    for (const plugin of plugins) {
      if (enabledIds && !enabledIds.has(plugin.id)) continue;
      try {
        await plugin.activate({
          pluginId: plugin.id,
          registerCommand: (id, handler) => {
            this.commands.set(`${plugin.id}:${id}`, handler);
          },
        });
        this.activePlugins.add(plugin.id);
      } catch (err) {
        console.error(`[ArcEDA PluginHost] Failed to activate ${plugin.id}:`, err);
      }
    }
  }
}
