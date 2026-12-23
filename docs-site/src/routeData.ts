// The API reference is generated in English only (starlight-openapi has no locales), so its pages
// name no Hebrew alternate: there is no /he/api/reference/ to point at.
import { defineRouteMiddleware } from '@astrojs/starlight/route-data';

export const isReference = (pathname: string) => pathname.startsWith(`${import.meta.env.BASE_URL.replace(/\/$/, '')}/api/reference/`);

export const onRequest = defineRouteMiddleware((context) => {
  if (!isReference(context.url.pathname)) return;
  const route = context.locals.starlightRoute;
  route.head = route.head.filter((h) => !(h.tag === 'link' && h.attrs?.rel === 'alternate' && h.attrs?.hreflang));
});
