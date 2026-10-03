import { redirect } from "next/navigation";

/**
 * The login page is the default landing page. Public registration is closed, so there
 * is nothing useful to show an anonymous visitor before they authenticate. The platform
 * description lives at /about for anyone who wants the background.
 */
export default function HomePage() {
  redirect("/login");
}
