/* cloud-client.mjs: the Supabase client, and nothing else.
 *
 * The one ES module in the game, because the library it loads is one, and the
 * only file that imports from esm.sh. It makes the client and hands it to
 * cloud.js (LR.Cloud), which is where everything else is.
 *
 * The family's sites on claudiu.win all keep the sign-in in the same cookie,
 * set for the whole domain: signing in on one signs in on all of them, and so
 * does signing out. Anywhere else, the dev server included, the cookie is this
 * site's alone. Each family game has a copy of this; keep them alike.
 *
 * Both values below are public by design. What anybody may read or change is
 * decided by the database.
 */
import { createBrowserClient } from '@supabase/ssr';

const SUPABASE_URL = 'https://dhmuuntdblzcqdofsuyt.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_XhU6pNR6RUD9brkU6kNEpQ_xAqHhesD';

const SHARED_DOMAIN = 'claudiu.win';
const shared = location.hostname === SHARED_DOMAIN || location.hostname.endsWith('.' + SHARED_DOMAIN);

window.LR.Cloud.attach(createBrowserClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  cookieOptions: { secure: location.protocol === 'https:', ...(shared ? { domain: SHARED_DOMAIN } : {}) }
}));
