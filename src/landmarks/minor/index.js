// Every temple outside the four great monuments. Neighbourhood shrines come with the chunks (catalog.js), named monuments are sites.
// Position and base height always come from world.landmarks; the facing is corrected by documented compass words in orient.js.
import { jagatiSite } from './jagati.js';
import { chitrakariniSite, kedarGouriSite, parasurameswarSite, siddheswarSite, tirtheswarSite, yameswarSite } from './named.js';
import { vaitalSite } from './vaital.js';

export { chunkColliders, chunkMeshes } from './chunks.js';
export const archetypes = {};
export const sites = [vaitalSite, siddheswarSite, parasurameswarSite, kedarGouriSite, chitrakariniSite, yameswarSite, jagatiSite, tirtheswarSite];
