'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {validate,validIdempotencyKey}=require('../server');
const valid={businessName:'Example',contactName:'Person',email:'ads@example.com',websiteUrl:'https://example.com',message:'',x:0,y:0,width:25,height:25,consent:true};
test('accepts valid request and normalizes email',()=>{const r=validate({...valid,email:' ADS@EXAMPLE.COM '});assert.deepEqual(r.bad,[]);assert.equal(r.d.email,'ads@example.com')});
test('rejects rectangles outside board',()=>assert.ok(validate({...valid,x:990}).bad.includes('selection')));
test('rejects small rectangles',()=>assert.ok(validate({...valid,width:20}).bad.includes('selection')));
test('requires consent',()=>assert.ok(validate({...valid,consent:false}).bad.includes('consent')));
test('rejects invalid email',()=>assert.ok(validate({...valid,email:'bad'}).bad.includes('email')));
test('rejects unsafe URL scheme',()=>assert.ok(validate({...valid,websiteUrl:'javascript:alert(1)'}).bad.includes('websiteUrl')));
test('rejects fractional coordinates',()=>assert.ok(validate({...valid,x:1.5}).bad.includes('x')));

test('accepts a canonical UUID idempotency key',()=>assert.equal(validIdempotencyKey('123e4567-e89b-42d3-a456-426614174000'),true));
test('rejects malformed idempotency keys',()=>assert.equal(validIdempotencyKey('not-a-uuid'),false));
test('rejects empty idempotency keys',()=>assert.equal(validIdempotencyKey(''),false));
