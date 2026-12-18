/* Cross-device PMX state client. Browser storage is only an offline cache; the API is authoritative. */
(function(root){'use strict';
  var OWNER='ansh4013', CACHE='pmx_cloud_cache_v1', state={owner:OWNER,sites:[],controls:{rateLimit:true,botChallenge:true,aiSeparation:true,consentGate:true,anomalyAlerts:true,servicePaused:false,edgeCache:true,originShield:true,ddosProtection:true,geoPolicy:false,cachePurge:false,tlsEnforce:true,wafRules:false,geoFence:false,hotlinkProtection:false},workspace:null,traffic:{bySite:{},events:[]},activity:[]}, listeners=[], ready=false, online=false, writeChain=Promise.resolve();
  function copy(x){return JSON.parse(JSON.stringify(x));}
  function cache(){try{root.localStorage.setItem(CACHE,JSON.stringify(state));}catch(e){}}
  function notify(){var s=copy(state);listeners.slice().forEach(function(fn){try{fn(s);}catch(e){}});}
  function merge(x){if(!x||typeof x!=='object')return;state=Object.assign(state,x,{owner:OWNER,controls:Object.assign(state.controls,x.controls||{})});ready=true;cache();notify();}
  function request(url,options){return root.fetch(url,Object.assign({credentials:'include',headers:{'Content-Type':'application/json'}},options||{})).then(function(r){if(r.status===401&&root.location&&!/\/(?:traffic|consumer-traffic)(?:\.html)?\/?$/.test(root.location.pathname)){var next=root.location.pathname+root.location.search;root.location.assign('/traffic?next='+encodeURIComponent(next));}return r.json().then(function(j){if(!r.ok)throw new Error(j.error||'Shared state request failed');return j;});});}
  function hydrate(){return request('/api/state').then(function(remote){online=true;merge(remote);return copy(state);}).catch(function(){online=false;try{var local=JSON.parse(root.localStorage.getItem(CACHE)||'null');if(local)merge(local);}catch(e){}return copy(state);});}
  function save(patch,activity){
    writeChain=writeChain.catch(function(){}).then(function(){
      var next=Object.assign(copy(state),patch||{}, {owner:OWNER});
      if(activity)next.activity=(next.activity||[]).concat([{type:String(activity.type||'update'),detail:String(activity.detail||''),at:new Date().toISOString()}]).slice(-200);
      return request('/api/state',{method:'PUT',body:JSON.stringify(next)}).then(function(remote){online=true;merge(remote);return copy(state);}).catch(function(){online=false;state=next;cache();notify();return copy(state);});
    });
    return writeChain;
  }
  function subscribe(fn){if(typeof fn!=='function')return function(){};listeners.push(fn);fn(copy(state));return function(){listeners=listeners.filter(function(x){return x!==fn;});};}
  root.PMXCloud={owner:OWNER,get:function(){return copy(state);},ready:function(){return ready;},status:function(){return {online:online,ready:ready};},hydrate:hydrate,save:save,record:function(type,detail){return save({}, {type:type,detail:detail});},subscribe:subscribe};
  hydrate();setInterval(hydrate,30000);
})(typeof self!=='undefined'?self:window);
