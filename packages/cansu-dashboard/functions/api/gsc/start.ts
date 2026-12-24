// Existing provider report reads remain unchanged. Enrollment is held until a reviewed
// session-bound, atomic replay-safe flow and owner credential persistence exist.
export const onRequestGet = async () => new Response(JSON.stringify({ok:false,error:'OAuth enrollment temporarily unavailable; existing authorized reporting is unaffected'}),{
 status:503,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-robots-tag':'noindex, nofollow','referrer-policy':'no-referrer'}
});
