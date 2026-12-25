import { useEffect } from "react";
import { fullTitle } from "../app/routeTitles";

// Refines the document title once a page knows its own heading (for example the lesson or exercise name). Runs after the shell has set the
// route's generic title, and only when the text changes, so ordinary re-renders and data refreshes never touch the title or the announcement.
export function usePageTitle(title: string | null | undefined) {
  useEffect(() => {
    if (title) document.title = fullTitle(title);
  }, [title]);
}
