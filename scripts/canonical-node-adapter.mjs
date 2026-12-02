export function canonicalNodeStandaloneEntry() {
  return {
    name: 'aidacamp-canonical-node-standalone-entry',
    hooks: {
      'astro:config:done'({ setAdapter }) {
        setAdapter({
          name: '@astrojs/node',
          entrypointResolution: 'auto',
          serverEntrypoint: new URL('../src/server/standalone-entry.ts', import.meta.url),
          adapterFeatures: {
            buildOutput: 'server',
            middlewareMode: 'classic',
            staticHeaders: false,
          },
          supportedAstroFeatures: {
            hybridOutput: 'stable',
            staticOutput: 'stable',
            serverOutput: 'stable',
            sharpImageService: 'stable',
            i18nDomains: 'experimental',
            envGetSecret: 'stable',
          },
        });
      },
    },
  };
}
