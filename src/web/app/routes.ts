import { route, type RouteConfig } from "@react-router/dev/routes";

export default [route(":collection/:id", "page.js")] satisfies RouteConfig;
