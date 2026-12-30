import test from 'node:test';
import assert from 'node:assert/strict';
import {reminder} from '../renewal-preview/reminder.mjs';
const day=86400000, chargeAt=Date.parse('2028-03-01T09:00:00+09:00');
const input={subscriptionId:'sub_fixture',plan:'monthly',status:'scheduled',acceptedAt:chargeAt-40*day,chargeAt,fee:7000};
test('Monthly notice and repeat suppression',()=>{
 const now=chargeAt-3*day,r=reminder(input,now);
 assert.match(r.text,/7,000円/);assert.match(r.text,/2028年3月1日/);
 assert.equal(reminder({...input,notified:[r.key]},now+60000),null);
 for(const patch of [{status:'stopped'},{status:'failed'},{acceptedAt:null},{fee:6000},{plan:'calendar'}])assert.equal(reminder({...input,...patch},now),null);
 for(const n of [4,2,0,-1])assert.equal(reminder(input,chargeAt-n*day),null);
});
test('Annual notice windows are independent',()=>{
 const x={...input,plan:'annual',fee:6000},a=reminder(x,chargeAt-30*day),b=reminder({...x,notified:[a.key]},chargeAt-7*day);
 assert.notEqual(a.key,b.key);assert.match(b.text,/6,000円/);
 assert.equal(reminder(x,chargeAt-3*day),null);
});