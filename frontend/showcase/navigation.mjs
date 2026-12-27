import { createUrlSync as createRouter } from '../src/lib/urlSync.ts';

// Hash routes let a static host serve one file, including on reload and back navigation.
export function createUrlSync(options) {
  const { history } = options;
  const current = () => new URL('https://keel.example/' + location.hash.slice(1).replace(/^\/+/, ''));
  return createRouter({
    ...options,
    history: {
      get state() { return history.state; },
      replaceState: (state, title, url) => history.replaceState(state, title, '#' + url),
      pushState: (state, title, url) => history.pushState(state, title, '#' + url),
    },
    location: {
      get pathname() { return current().pathname; },
      get search() { return current().search; },
    },
  });
}
