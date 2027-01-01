// Public personal website only; never enroll the separate Cansu administration origin.
if (window.isSecureContext && 'serviceWorker' in navigator) {
 const host=window.location.hostname;
 if (host==='teyfikgokdemir.com'||host==='www.teyfikgokdemir.com'||host==='teyfikgokdemir.com.tr'||host==='www.teyfikgokdemir.com.tr'||host==='localhost'||host==='127.0.0.1'||host.endsWith('.teyfikgokdemir.pages.dev')||host==='teyfikgokdemir.pages.dev') navigator.serviceWorker.register('/sw.js',{scope:'/',updateViaCache:'none'}).catch(()=>{});
}
