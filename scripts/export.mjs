import {DatabaseSync} from 'node:sqlite'
import {existsSync} from 'node:fs'
import assert from 'node:assert/strict'
const file=process.argv[2]
assert(file&&!existsSync(file),'请提供新的 SQLite 输出路径')
const db=new DatabaseSync(file)
db.exec('PRAGMA foreign_keys=ON')
db.prepare("ATTACH DATABASE ? AS src").run(process.env.GOLD_DB||'local/atlas.sqlite')
try{
 db.exec(`
 BEGIN;
 CREATE TABLE events(id TEXT PRIMARY KEY, date TEXT NOT NULL, title TEXT NOT NULL, summary TEXT, topic TEXT, action TEXT, record_type TEXT, thread TEXT, category TEXT, region TEXT, source TEXT, url TEXT, published_at TEXT, weight INTEGER);
 INSERT INTO events
 SELECT e.id,e.date,e.body->>'title',e.body->>'summary',c.topic,c.action,c.kind,c.thread,e.body->>'category',e.body->>'region',e.body->>'source',e.body->>'url',e.body->>'time',e.body->>'weight'
 FROM src.events e JOIN src.event_catalog c ON c.event_id=e.id ORDER BY e.date;
 CREATE TABLE actors(event_id TEXT REFERENCES events(id), actor TEXT, PRIMARY KEY(event_id,actor));
 INSERT INTO actors SELECT DISTINCT c.event_id,p.value FROM src.event_catalog c,json_each(c.actors) p;
 CREATE TABLE relations(event_id TEXT REFERENCES events(id),prior_id TEXT REFERENCES events(id),explanation TEXT,PRIMARY KEY(event_id,prior_id));
 INSERT INTO relations SELECT l.event_id,l.prior_id,n.value FROM src.event_links l JOIN src.events e ON e.id=l.event_id LEFT JOIN json_each(e.body,'$.linkNotes') n ON n.key=l.prior_id;
 CREATE TABLE story(event_id TEXT PRIMARY KEY REFERENCES events(id),arc TEXT,phase TEXT,phase_note TEXT,origin_id TEXT REFERENCES events(id),intro TEXT);
 INSERT INTO story SELECT id,body->>'arc',body->>'phase',body->>'phaseNote',body->>'originId',body->>'arcIntro' FROM src.events WHERE body->>'arc' IS NOT NULL;
 CREATE INDEX arc_idx ON story(arc,phase);
 CREATE TABLE chains AS SELECT id,body->>'title' title,body->>'summary' summary,body->>'topic' topic,body->>'from' start_date,body->>'to' end_date,body->>'symbol' symbol,body->>'version' version FROM src.chains;
 CREATE TABLE steps AS SELECT c.id chain_id,s.key position,s.value->>'eventId' event_id,s.value->>'stage' stage,s.value->>'track' track,s.value->>'note' note FROM src.chains c,json_each(c.body,'$.steps') s;
 CREATE TABLE highlights AS SELECT c.id chain_id,s.value->>'date' date,s.value->>'eventIds' event_ids,s.value->>'note' note FROM src.chains c,json_each(c.body,'$.highlights') s;
 CREATE TABLE prices AS SELECT symbol,date,close,source FROM src.prices;
 CREATE TABLE analogs AS SELECT event_id, matches FROM src.analogs;
 CREATE TABLE decisions AS SELECT id,body FROM src.decisions;
 CREATE TABLE judgment_log AS SELECT * FROM src.judgment_log;
 CREATE TABLE comparison_sets AS SELECT id,body->>'name' name,body->>'title' title,body->>'summary' summary FROM src.comparison_sets;
 CREATE TABLE comparison_cases AS SELECT s.id group_id,c.key position,c.value->>'eventId' event_id,c.value->>'chainId' chain_id,c.value->>'label' label,c.value->>'factor' factor,c.value->>'note' note FROM src.comparison_sets s,json_each(s.body,'$.cases') c;
 CREATE TABLE comparison_steps AS SELECT s.id group_id,c.key case_position,e.key position,e.value event_id FROM src.comparison_sets s,json_each(s.body,'$.cases') c,json_each(c.value,'$.eventIds') e;
 CREATE TABLE paths AS SELECT c.id chain_id,p.key position,p.value->>'name' name,p.value->>'note' note FROM src.chains c,json_each(c.body,'$.paths') p;
 CREATE TABLE path_events AS SELECT c.id chain_id,p.key path_position,e.key position,e.value event_id FROM src.chains c,json_each(c.body,'$.paths') p,json_each(p.value,'$.eventIds') e;
 CREATE INDEX path_idx ON path_events(chain_id,path_position,position);
 CREATE VIEW path_history AS SELECT p.chain_id,p.name,p.note,e.position,a.* FROM paths p JOIN path_events e ON e.chain_id=p.chain_id AND e.path_position=p.position JOIN archive a ON a.id=e.event_id;
 CREATE UNIQUE INDEX price_idx ON prices(symbol,date);
 CREATE INDEX date_idx ON events(date);
 CREATE INDEX subject_idx ON events(topic,action);
 CREATE INDEX thread_idx ON events(thread,date);
 CREATE INDEX actor_idx ON actors(actor,event_id);
 CREATE INDEX step_idx ON steps(event_id);
 CREATE VIEW archive AS SELECT e.*,s.arc,s.phase,s.phase_note,s.origin_id,s.intro,(SELECT group_concat(actor,' / ') FROM actors a WHERE a.event_id=e.id) actors FROM events e LEFT JOIN story s ON s.event_id=e.id;
 COMMIT;`)
 assert.equal(db.prepare('pragma integrity_check').get().integrity_check,'ok')
 assert.equal(db.prepare('select count(*) as n from events').get().n,db.prepare('select count(*) as n from src.events').get().n)
 console.log(db.prepare('SELECT record_type,count(*) AS n FROM events GROUP BY record_type').all())
 console.log(db.prepare('SELECT topic,count(*) AS n FROM events GROUP BY topic ORDER BY n DESC LIMIT 16').all())
 console.log(db.prepare('SELECT count(*) n FROM relations').get(),db.prepare('SELECT count(*) n FROM prices').get())
}finally{db.close()}
