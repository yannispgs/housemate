/**
 * Whether the phone is on a network, as the browser tells it, as a store the
 * whole app can read. It says no more than that: a phone on a network that
 * leads nowhere still reads as online, and a write may fail all the same.
 */

/** Whether the browser says there is a network. */
export function isOnline(): boolean {
  return navigator.onLine;
}

/** Subscribes to the network going and coming back; returns the unsubscribe. */
export function subscribeNetwork(listener: () => void): () => void {
  window.addEventListener("online", listener);
  window.addEventListener("offline", listener);

  return () => {
    window.removeEventListener("online", listener);
    window.removeEventListener("offline", listener);
  };
}

/** Calls `listener` each time the network returns; returns the unsubscribe. */
export function onNetworkReturn(listener: () => void): () => void {
  window.addEventListener("online", listener);

  return () => {
    window.removeEventListener("online", listener);
  };
}
