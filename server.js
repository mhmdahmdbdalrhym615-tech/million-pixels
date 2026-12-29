'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{URL}=require('node:url');
const PORT=Number(process.env.PORT||3000),ROOT=path.join(__dirname,'public'),MAX=16384,COOKIE='mp_admin',TTL=43200;
let pool=null;
if(process.env.DATABASE_URL){const {Pool}=require('pg');pool=new Pool({connectionString:process.env.DATABASE_URL,ssl:process.env.PGSSLMODE==='require'?{rejectUnauthorized:false}:false,max:5,connectionTimeoutMillis:10000})}
const schema=`
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE TABLE IF NOT EXISTS advertiser_requests(
 id BIGSERIAL PRIMARY KEY,
 idempotency_key UUID UNIQUE,
 request_hash CHAR(64),
 business_name VARCHAR(120) NOT NULL,
 contact_name VARCHAR(120) NOT NULL,
 email VARCHAR(254) NOT NULL,
 website_url VARCHAR(500) NOT NULL,
 message VARCHAR(1500) NOT NULL DEFAULT '',
 x INTEGER NOT NULL CHECK(x>=0 AND x<1000),
 y INTEGER NOT NULL CHECK(y>=0 AND y<1000),
 width INTEGER NOT NULL CHECK(width>0 AND width<=1000),
 height INTEGER NOT NULL CHECK(height>0 AND height<=1000),
 status VARCHAR(24) NOT NULL DEFAULT 'pending_review',
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 CHECK(x+width<=1000),
 CHECK(y+height<=1000)
);
ALTER TABLE advertiser_requests ADD COLUMN IF NOT EXISTS idempotency_key UUID;
ALTER TABLE advertiser_requests ADD COLUMN IF NOT EXISTS request_hash CHAR(64);
CREATE UNIQUE INDEX IF NOT EXISTS advertiser_requests_idempotency_key_uidx ON advertiser_requests(idempotency_key);
CREATE INDEX IF NOT EXISTS advertiser_requests_status_idx ON advertiser_requests(status);
CREATE TABLE IF NOT EXISTS published_ads(
 id BIGSERIAL PRIMARY KEY,
 request_id BIGINT NOT NULL UNIQUE REFERENCES advertiser_requests(id) ON DELETE CASCADE,
 business_name VARCHAR(120) NOT NULL,
 image_url VARCHAR(800) NOT NULL,
 target_url VARCHAR(500) NOT NULL,
 alt_text VARCHAR(180) NOT NULL,
 x INTEGER NOT NULL CHECK(x>=0 AND x<1000),
 y INTEGER NOT NULL CHECK(y>=0 AND y<1000),
 width INTEGER NOT NULL CHECK(width>0 AND width<=1000),
 height INTEGER NOT NULL CHECK(height>0 AND height<=1000),
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 CHECK(x+width<=1000),
 CHECK(y+height<=1000),
 CONSTRAINT published_ads_no_overlap EXCLUDE USING gist(
   int4range(x,x+width,'[)') WITH &&,
   int4range(y,y+height,'[)') WITH &&
 )
);
`;
const attempts=new Map();
const UUID_RE=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function validIdempotencyKey(value){return typeof value==='string'&&UUID_RE.test(value)}
function send(res,status,data){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});res.end(JSON.stringify(data))}
function read(req){return new Promise((ok,no)=>{let s='';req.on('data',c=>{s+=c;if(Buffer.byteLength(s)>MAX){no(Error('large'));req.destroy()}});req.on('end',()=>{try{ok(JSON.parse(s||'{}'))}catch{no(Error('json'))}});req.on('error',no)})}
const clean=(v,n)=>typeof v==='string'?v.trim().slice(0,n):'';
function httpUrl(v,https=false){try{const u=new URL(v);return https?u.protocol==='https:':['http:','https:'].includes(u.protocol)}catch{return false}}
function validate(p){const d={businessName:clean(p.businessName,120),contactName:clean(p.contactName,120),email:clean(p.email,254).toLowerCase(),websiteUrl:clean(p.websiteUrl,500),message:clean(p.message,1500),x:Number(p.x),y:Number(p.y),width:Number(p.width),height:Number(p.height)},bad=[];if(!d.businessName)bad.push('businessName');if(!d.contactName)bad.push('contactName');if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email))bad.push('email');if(!httpUrl(d.websiteUrl))bad.push('websiteUrl');for(const k of ['x','y','width','height'])if(!Number.isInteger(d[k]))bad.push(k);if(d.x<0||d.y<0||d.width<25||d.height<25||d.x+d.width>1000||d.y+d.height>1000)bad.push('selection');if(p.consent!==true)bad.push('consent');return{d,bad:[...new Set(bad)]}}
function sameOrigin(req){try{return !!req.headers.origin&&new URL(req.headers.origin).host.toLowerCase()===String(req.headers.host).toLowerCase()}catch{return false}}
function configured(){return !!(process.env.ADMIN_PASSWORD&&process.env.SESSION_SECRET&&process.env.SESSION_SECRET.length>=32)}
function sign(s){return crypto.createHmac('sha256',process.env.SESSION_SECRET).update(s).digest('base64url')}
function token(){const p=Buffer.from(JSON.stringify({exp:Math.floor(Date.now()/1000)+TTL,n:crypto.randomBytes(12).toString('hex')})).toString('base64url');return p+'.'+sign(p)}
function admin(req){if(!configured())return false;const m=(req.headers.cookie||'').match(/(?:^|;\s*)mp_admin=([^;]+)/);if(!m)return false;const a=m[1].split('.');if(a.length!==2||!crypto.timingSafeEqual(Buffer.from(a[1]),Buffer.from(sign(a[0]))))return false;try{return JSON.parse(Buffer.from(a[0],'base64url')).exp>Math.floor(Date.now()/1000)}catch{return false}}
function rate(key,limit,window){const now=Date.now();let x=attempts.get(key);if(!x||x.until<now)x={n:0,until:now+window};x.n++;attempts.set(key,x);if(attempts.size>3000)for(const [k,v] of attempts)if(v.until<now)attempts.delete(k);return x.n<=limit}
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp'};
function serve(res,p){const file=path.resolve(ROOT,'.'+(p==='/'?'/index.html':p));if(!file.startsWith(ROOT+path.sep)){res.writeHead(403);return res.end('Forbidden')}fs.readFile(file,(e,b)=>{if(e){res.writeHead(404);return res.end('Not found')}res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream','Cache-Control':p==='/admin.html'?'no-store':'public,max-age=300','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'strict-origin-when-cross-origin','Content-Security-Policy':"default-src 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self'; connect-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"});res.end(b)})}
async function handle(req,res){
 const u=new URL(req.url,'http://localhost'),p=decodeURIComponent(u.pathname),ip=req.socket.remoteAddress||'unknown';
 if(p==='/api/health'&&req.method==='GET')return send(res,200,{ok:true,databaseConfigured:!!pool,adminConfigured:configured()});
 if(p==='/api/ready'&&req.method==='GET'){if(!pool)return send(res,503,{ok:false,databaseConfigured:false});await pool.query('SELECT 1');return send(res,200,{ok:true,databaseConfigured:true})}
 if(p==='/api/ads'&&req.method==='GET'){if(!pool)return send(res,200,{ads:[]});const q=await pool.query('SELECT id,business_name AS "businessName",image_url AS "imageUrl",target_url AS "targetUrl",alt_text AS "altText",x,y,width,height FROM published_ads ORDER BY created_at');return send(res,200,{ads:q.rows})}
 if(p==='/api/requests'&&req.method==='POST'){
  if(!pool)return send(res,503,{error:'قاعدة البيانات غير متصلة.'});
  if(!sameOrigin(req))return send(res,403,{error:'طلب غير مسموح.'});
  if(!rate('r:'+ip,8,3600000))return send(res,429,{error:'محاولات كثيرة. حاول لاحقًا.'});
  const idempotencyKey=String(req.headers['idempotency-key']||'');
  if(!validIdempotencyKey(idempotencyKey))return send(res,400,{error:'معرّف المحاولة غير صالح. أعد تحميل الصفحة.'});
  let b;try{b=await read(req)}catch(e){return send(res,e.message==='large'?413:400,{error:'بيانات غير صالحة.'})}
  const {d,bad}=validate(b);
  if(bad.length)return send(res,422,{error:'راجع بيانات النموذج.',fields:bad});
  const requestHash=crypto.createHash('sha256').update(JSON.stringify(d)).digest('hex');
  const prior=await pool.query('SELECT id,created_at,request_hash FROM advertiser_requests WHERE idempotency_key=$1',[idempotencyKey]);
  if(prior.rowCount){
   if(prior.rows[0].request_hash!==requestHash)return send(res,409,{error:'تغيّرت بيانات محاولة الإرسال. لا نعيد استخدامها منعًا لتكرار الطلب.'});
   return send(res,200,{ok:true,requestId:prior.rows[0].id,status:'pending_review',createdAt:prior.rows[0].created_at,duplicate:true});
  }
  const q=await pool.query('SELECT 1 FROM published_ads WHERE NOT(x+width<=$1 OR $1+$3<=x OR y+height<=$2 OR $2+$4<=y) LIMIT 1',[d.x,d.y,d.width,d.height]);
  if(q.rowCount)return send(res,409,{error:'المساحة المختارة غير متاحة.'});
  const r=await pool.query(
   'INSERT INTO advertiser_requests(idempotency_key,request_hash,business_name,contact_name,email,website_url,message,x,y,width,height) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT (idempotency_key) DO NOTHING RETURNING id,created_at',
   [idempotencyKey,requestHash,d.businessName,d.contactName,d.email,d.websiteUrl,d.message,d.x,d.y,d.width,d.height]
  );
  if(r.rowCount)return send(res,201,{ok:true,requestId:r.rows[0].id,status:'pending_review',createdAt:r.rows[0].created_at});
  const duplicate=await pool.query('SELECT id,created_at,request_hash FROM advertiser_requests WHERE idempotency_key=$1',[idempotencyKey]);
  if(!duplicate.rowCount)return send(res,503,{error:'تعذر تأكيد حفظ الطلب. أعد المحاولة بنفس الصفحة.'});
  if(duplicate.rows[0].request_hash!==requestHash)return send(res,409,{error:'تغيّرت بيانات محاولة الإرسال. لا نعيد استخدامها منعًا لتكرار الطلب.'});
  return send(res,200,{ok:true,requestId:duplicate.rows[0].id,status:'pending_review',createdAt:duplicate.rows[0].created_at,duplicate:true});
 }
 if(p==='/api/admin/session'&&req.method==='GET')return send(res,admin(req)?200:401,{authenticated:admin(req)});
 if(p==='/api/admin/login'&&req.method==='POST'){if(!configured())return send(res,503,{error:'إعدادات المسؤول غير مكتملة.'});if(!sameOrigin(req))return send(res,403,{error:'طلب غير مسموح.'});if(!rate('l:'+ip,6,900000))return send(res,429,{error:'محاولات دخول كثيرة.'});let b;try{b=await read(req)}catch{return send(res,400,{error:'بيانات غير صالحة.'})}const a=crypto.createHash('sha256').update(clean(b.password,300)).digest(),z=crypto.createHash('sha256').update(process.env.ADMIN_PASSWORD).digest();if(!crypto.timingSafeEqual(a,z))return send(res,401,{error:'كلمة المرور غير صحيحة.'});const secure=process.env.NODE_ENV==='production'?'; Secure':'';res.setHeader('Set-Cookie',COOKIE+'='+token()+'; HttpOnly; SameSite=Strict; Path=/; Max-Age='+TTL+secure);return send(res,200,{ok:true})}
 if(p==='/api/admin/logout'&&req.method==='POST'){if(!sameOrigin(req))return send(res,403,{error:'طلب غير مسموح.'});const secure=process.env.NODE_ENV==='production'?'; Secure':'';res.setHeader('Set-Cookie',COOKIE+'=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'+secure);return send(res,200,{ok:true})}
 if(p==='/api/admin/requests'&&req.method==='GET'){if(!pool)return send(res,503,{error:'قاعدة البيانات غير متصلة.'});if(!admin(req))return send(res,401,{error:'سجل الدخول.'});const s=['pending_review','approved','rejected','all'].includes(u.searchParams.get('status'))?u.searchParams.get('status'):'pending_review';const q=await pool.query("SELECT id,business_name,contact_name,email,website_url,message,x,y,width,height,status,created_at FROM advertiser_requests WHERE ($1='all' OR status=$1) ORDER BY created_at DESC LIMIT 100",[s]);return send(res,200,{requests:q.rows})}
 const m=p.match(/^\/api\/admin\/requests\/(\d+)\/(approve|reject)$/);if(m&&req.method==='POST'){if(!pool)return send(res,503,{error:'قاعدة البيانات غير متصلة.'});if(!sameOrigin(req))return send(res,403,{error:'طلب غير مسموح.'});if(!admin(req))return send(res,401,{error:'سجل الدخول.'});const id=Number(m[1]);if(m[2]==='reject'){const q=await pool.query("UPDATE advertiser_requests SET status='rejected' WHERE id=$1 AND status='pending_review' RETURNING id",[id]);return q.rowCount?send(res,200,{ok:true}):send(res,409,{error:'الطلب غير موجود أو تمت مراجعته.'})}let b;try{b=await read(req)}catch{return send(res,400,{error:'بيانات غير صالحة.'})}const imageUrl=clean(b.imageUrl,800),altText=clean(b.altText,180);if(!httpUrl(imageUrl,true))return send(res,422,{error:'رابط الصورة يجب أن يكون HTTPS.'});const c=await pool.connect();try{await c.query('BEGIN');const q=await c.query('SELECT * FROM advertiser_requests WHERE id=$1 FOR UPDATE',[id]);if(!q.rowCount||q.rows[0].status!=='pending_review'){await c.query('ROLLBACK');return send(res,409,{error:'الطلب غير متاح للمراجعة.'})}const r=q.rows[0];await c.query('INSERT INTO published_ads(request_id,business_name,image_url,target_url,alt_text,x,y,width,height) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',[id,r.business_name,imageUrl,r.website_url,altText||r.business_name,r.x,r.y,r.width,r.height]);await c.query("UPDATE advertiser_requests SET status='approved' WHERE id=$1",[id]);await c.query('COMMIT');return send(res,200,{ok:true,status:'approved'})}catch(e){await c.query('ROLLBACK').catch(()=>{});if(e.code==='23P01'||e.code==='23505')return send(res,409,{error:'المساحة تتداخل مع إعلان منشور أو سبق اعتماد الطلب.'});console.error(e);return send(res,500,{error:'تعذر اعتماد الإعلان.'})}finally{c.release()}}
 if(p.startsWith('/api/'))return send(res,404,{error:'API route not found.'});if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);return res.end('Method not allowed')}return serve(res,p)
}
async function start(){if(pool){await pool.query(schema);console.log('Database schema ready')}else console.warn('DATABASE_URL missing: database features disabled');if(!configured())console.warn('Admin login disabled: configure ADMIN_PASSWORD and SESSION_SECRET');const s=http.createServer((q,r)=>handle(q,r).catch(e=>{console.error(e);if(!r.headersSent)send(r,500,{error:'خطأ غير متوقع.'})}));s.requestTimeout=15000;s.headersTimeout=10000;s.listen(PORT,'0.0.0.0',()=>console.log('Million Pixels on '+PORT));const stop=async()=>{s.close();if(pool)await pool.end();process.exit(0)};process.on('SIGTERM',stop);process.on('SIGINT',stop)}
if(require.main===module)start().catch(e=>{console.error(e);process.exit(1)});
module.exports={validate,validIdempotencyKey};
