-- LOCAL ONLY: Fälle zu 20261212120000_contact_read_heat_goals_commands.sql.
-- Voraussetzung: contact_read_heat_goals_commands_stub.sql und beide Migrationen.
-- Alles in einer Transaktion mit rollback. Ohne die Migration scheitert der Fall B.
\set ON_ERROR_STOP on
begin;
grant select on public.connections, public.connection_permissions to authenticated;
grant select on public.dog_heat_cycles, public.dog_heat_phases, public.dog_heat_phases, public.dog_heat_observations, public.dog_goals to authenticated;
insert into auth.users values ('a0000000-0000-0000-0000-000000000001'),('b0000000-0000-0000-0000-000000000002'),('c0000000-0000-0000-0000-000000000003'),('d0000000-0000-0000-0000-000000000004');
-- A = Halterin, B = Kontakt ohne Freigabe, C = Kontakt mit Freigabe, D = Trainer (trainer_client)
insert into public.dogs(id,owner_id,name) values ('aaaaaaaa-0000-0000-0000-000000000001','a0000000-0000-0000-0000-000000000001','Malu');
insert into public.dog_heat_cycles(id,owner_id,dog_id,start_date) values ('cccccccc-0000-0000-0000-000000000001','a0000000-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000001','2026-11-01');
insert into public.dog_heat_phases(owner_id,dog_id,heat_cycle_id,phase_type,start_date) values ('a0000000-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000001','cccccccc-0000-0000-0000-000000000001','proestrus','2026-11-01');
insert into public.dog_goals(owner_id,dog_id,title) values ('a0000000-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000001','IGP 1');
insert into public.connections(id,owner_user_id,connected_user_id,status,connection_type) values
 ('11111111-0000-0000-0000-000000000001','a0000000-0000-0000-0000-000000000001','b0000000-0000-0000-0000-000000000002','accepted','contact'),
 ('11111111-0000-0000-0000-000000000002','a0000000-0000-0000-0000-000000000001','c0000000-0000-0000-0000-000000000003','accepted','contact'),
 ('11111111-0000-0000-0000-000000000003','a0000000-0000-0000-0000-000000000001','d0000000-0000-0000-0000-000000000004','accepted','trainer_client');
insert into public.connection_permissions values ('11111111-0000-0000-0000-000000000001',false,false),('11111111-0000-0000-0000-000000000002',true,true);
-- D hat absichtlich keine permissions-Zeile (alte Trainer-Verbindung)
create temp table r(who text, heat int, goals int); grant all on r to authenticated;
set local role authenticated;
select set_config('request.jwt.claim.sub','a0000000-0000-0000-0000-000000000001',true);
insert into r select 'A-halterin',(select count(*) from dog_heat_cycles)+(select count(*) from dog_heat_phases),(select count(*) from dog_goals);
select set_config('request.jwt.claim.sub','b0000000-0000-0000-0000-000000000002',true);
insert into r select 'B-kontakt-ohne',(select count(*) from dog_heat_cycles)+(select count(*) from dog_heat_phases),(select count(*) from dog_goals);
select set_config('request.jwt.claim.sub','c0000000-0000-0000-0000-000000000003',true);
insert into r select 'C-kontakt-mit',(select count(*) from dog_heat_cycles)+(select count(*) from dog_heat_phases),(select count(*) from dog_goals);
select set_config('request.jwt.claim.sub','d0000000-0000-0000-0000-000000000004',true);
insert into r select 'D-trainer',(select count(*) from dog_heat_cycles)+(select count(*) from dog_heat_phases),(select count(*) from dog_goals);
reset role;
select * from r;
do $$ begin
 if (select heat+goals from r where who='A-halterin')<>3 then raise exception 'A'; end if;
 if (select heat+goals from r where who='B-kontakt-ohne')<>0 then raise exception 'B sieht noch'; end if;
 if (select heat+goals from r where who='C-kontakt-mit')<>3 then raise exception 'C'; end if;
 if (select heat+goals from r where who='D-trainer')<>3 then raise exception 'D Trainer verliert Zugriff'; end if;
 raise notice 'ALLE FAELLE OK';
end $$;
rollback;
