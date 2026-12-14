-- Placeholder program content. Admins can edit all of this in the Admin Portal.
insert into public.settings (key, value) values
  ('ghl_sync_enabled', 'false'::jsonb),
  ('admin_emails', '["jim@larsenlifegroup.com"]'::jsonb),
  ('branding', '{"org_name":"Larsen Life Group","program_name":"90-Day Probationary Hub","primary":"#1f3a5f","accent":"#c9a227"}'::jsonb)
on conflict (key) do nothing;

insert into public.activity_types (key, label, weekly_target, sort) values
  ('dials','Dials',100,10),
  ('appointments','Appointments set',10,20),
  ('presentations','Presentations',5,30),
  ('applications','Applications submitted',2,40),
  ('training_hours','Training hours',3,50)
on conflict (key) do nothing;

insert into public.requirements (title, description, category, due_day, sort) values
  ('Complete onboarding orientation','Watch the LLG orientation and confirm your profile details. (placeholder)','training',3,10),
  ('Build a 100-name contact list','Warm market list submitted to your upline. (placeholder)','activity',7,20),
  ('Submit E&O proof of coverage','Upload or send proof of active E&O. (placeholder)','compliance',7,30),
  ('Complete AML certification','Anti-money-laundering course certificate. (placeholder)','compliance',14,40),
  ('Submit carrier contracting','Contracting paperwork submitted for core carriers. (placeholder)','licensing',14,50),
  ('Complete product training','Core product training modules. (placeholder)','training',21,60),
  ('Complete compliance and ethics training','(placeholder)','compliance',21,70),
  ('Three field-training appointments with upline','Joint appointments observed or run with your upline. (placeholder)','training',30,80),
  ('Attend four weekly team training calls','(placeholder)','training',30,90),
  ('Submit first application','(placeholder)','milestone',30,100),
  ('30-day review with upline','(placeholder)','milestone',30,110),
  ('First policy placed','(placeholder)','milestone',45,120),
  ('60-day review','(placeholder)','milestone',60,130),
  ('90-day final review','Graduation decision. (placeholder)','milestone',90,140);

insert into public.resources (title, url, category, description, sort) values
  ('Onboarding checklist (placeholder)', null, 'Onboarding', 'Link to be supplied from GHL discovery', 10),
  ('Weekly team training call (placeholder)', null, 'Training calls', 'Zoom link to be supplied', 20),
  ('Book time with your upline (placeholder)', null, 'Scheduling', 'GHL calendar link to be supplied', 30),
  ('LLG brand kit (placeholder)', null, 'Branding', 'Logo and colors to be supplied', 40),
  ('Compliance handbook (placeholder)', null, 'Documentation', 'Document link to be supplied', 50);
