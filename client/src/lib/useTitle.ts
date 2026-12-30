import { useEffect } from "react";

/** Names the browser tab, which is also the first thing a screen reader says about a page. */
export function useTitle(title?: string) {
  useEffect(() => { document.title = title ? `${title} - ProtoLab` : "ProtoLab"; }, [title]);
}
