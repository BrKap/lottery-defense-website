// Local development and root deployments use /. Pages supplies its actual mount.
export default {
  base: process.env.SITE_BASE || '/',
  // The shared module finishes loading before synchronous scoring starts.
  build: { target: 'es2022' },
  worker: { format: 'es' },
};
