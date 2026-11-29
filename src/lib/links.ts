/**
 * Where a tap on a player's name or face leads: their card, which opens as a sheet over
 * whatever page you are on (src/app/@sheet); loaded directly it is their profile.
 */
export const playerCardHref = (playerId: string) => `/players/${playerId}/card`;
