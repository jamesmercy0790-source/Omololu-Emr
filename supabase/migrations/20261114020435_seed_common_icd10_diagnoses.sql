insert into public.diagnosis_catalog(code,name,category,is_active) values
('A09','Other gastroenteritis and colitis of infectious and unspecified origin','Digestive',true),
('B34.9','Viral infection, unspecified','Infectious disease',true),
('D50.9','Iron deficiency anaemia, unspecified','Haematology',true),
('E11.9','Type 2 diabetes mellitus without complications','Endocrine',true),
('E78.5','Hyperlipidaemia, unspecified','Metabolic',true),
('I10','Essential (primary) hypertension','Cardiovascular',true),
('J06.9','Acute upper respiratory infection, unspecified','Respiratory',true),
('J18.9','Pneumonia, unspecified organism','Respiratory',true),
('J45','Asthma','Respiratory',true),
('K21.9','Gastro-oesophageal reflux disease without oesophagitis','Digestive',true),
('M54.5','Low back pain','Musculoskeletal',true),
('N39.0','Urinary tract infection, site not specified','Genitourinary',true),
('R05','Cough','Symptoms and signs',true),
('R10.9','Unspecified abdominal pain','Symptoms and signs',true),
('R50.9','Fever, unspecified','Symptoms and signs',true),
('R51','Headache','Symptoms and signs',true),
('Z00.0','General medical examination','Health services',true)
on conflict(code) do update set name=excluded.name,category=excluded.category,is_active=true;
