// Sends signed-out visitors from /admin to /login.
export { proxy } from "easy-cms/proxy";

export const config = { matcher: ["/admin/:path*"] };
