import { SearchService, settingsRoute, managementTool } from './src/service.js';

export const name = 'dawn-search';
export const inject = ['web', 'credentials'];

export function apply(ctx) {
  const service = new SearchService(ctx.credentials);
  ctx.effect(() => () => service.router.dispose());
  ctx.web.registerSearchProvider(service.provider('search'));
  ctx.web.registerFetchProvider(service.provider('fetch'));

  // Optional surfaces: headless installations still get both providers.
  ctx.inject(['webServer'], host => {
    host.effect(() => host.webServer.register(settingsRoute(service)));
  });
  ctx.inject(['tools'], host => {
    host.tools.register(managementTool(service));
  });
}
