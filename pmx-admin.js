/* PMX Admin Bridge
 * Browser-wide owner control state for every PMX surface.
 * It intentionally uses the browser profile as the shared workspace boundary:
 * localStorage persists the owner state and BroadcastChannel synchronizes open tabs/windows.
 */
(function(root){'use strict';
  var KEY='pmx_admin_v1', CHANNEL='pmx_admin_channel_v1', OWNER='ansh4013';
  var defaults={owner:OWNER,revision:0,controls:{rateLimit:true,botChallenge:true,aiSeparation:true,consentGate:true,anomalyAlerts:true},activePage:'',lastActivity:null};
  function clone(x){return JSON.parse(JSON.stringify(x));}
  function read(){try{var x=JSON.parse(root.localStorage.getItem(KEY)||'null');return Object.assign(clone(defaults),x||{}, {owner:OWNER,controls:Object.assign({},defaults.controls,x&&x.controls||{})});}catch(e){return clone(defaults);}}
  var state=read(), listeners=[];
  var bc=null; try{bc=root.BroadcastChannel?new root.BroadcastChannel(CHANNEL):null;}catch(e){bc=null;}
  function persist(next,reason){state=Object.assign(read(),next,{owner:OWNER,revision:Date.now(),lastActivity:{type:reason||'update',at:new Date().toISOString(),owner:OWNER}});try{root.localStorage.setItem(KEY,JSON.stringify(state));}catch(e){};if(bc)try{bc.postMessage({type:'pmx-admin-sync',state:state});}catch(e){};emit();}
  function emit(){var snap=clone(state);listeners.slice().forEach(function(fn){try{fn(snap);}catch(e){}});}
  if(bc)bc.onmessage=function(e){if(e.data&&e.data.type==='pmx-admin-sync'&&e.data.state){state=Object.assign(read(),e.data.state,{owner:OWNER});emit();}};
  root.addEventListener('storage',function(e){if(e.key===KEY){state=read();emit();}});
  root.PMXAdmin={owner:OWNER,get:function(){return clone(state);},setControls:function(controls){persist({controls:Object.assign({},state.controls,controls)},'controls-updated');},setControl:function(name,value){var c={};c[name]=!!value;this.setControls(c);},record:function(type,detail){persist({lastActivity:{type:type,detail:detail||'',at:new Date().toISOString(),owner:OWNER}},'activity-recorded');},page:function(name){var next=read();if(next.activePage!==name)persist({activePage:String(name||'')},'page-opened');},subscribe:function(fn){if(typeof fn!=='function')return function(){};listeners.push(fn);fn(clone(state));return function(){listeners=listeners.filter(function(x){return x!==fn;});};},channel:CHANNEL,storageKey:KEY};
})(typeof self!=='undefined'?self:window);
