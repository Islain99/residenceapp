-- =====================================================================
-- additions/0015_dossier_sante.sql — Données FICTIVES du dossier de santé
-- (migration 0015) : profils, médicaments, doses d'hier et de ce matin,
-- incidents et accidents. Chambres 101 à 111 seulement : 112 à 115 restent
-- sans dossier pour les tests de l'API.
--
-- Chargé après seed.sql (base neuve), ou seul sur une base de démonstration
-- déjà en place (npm run db:setup avec SEED_DEMO=true). Sans effet si :
--   * la résidence fictive des Érables n'existe pas (base réelle) ;
--   * elle a déjà des profils de santé (chargé une fois seulement).
-- =====================================================================

DO $seed$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM residences WHERE id = '00000000-0000-4000-8000-000000000001')
     OR EXISTS (SELECT 1 FROM health_profiles WHERE residence_id = '00000000-0000-4000-8000-000000000001') THEN
    RAISE NOTICE '[seed] dossier de santé fictif : rien à faire';
    RETURN;
  END IF;

  INSERT INTO health_profiles (residence_id, resident_id, allergies, diagnoses, physician, pharmacy, care_level, cpr,
                               care_level_date, mobility, diet, fall_risk, wandering_risk, swallowing_risk, other_alerts, updated_by)
  SELECT r.residence_id, r.id, p.allergies, p.diagnoses, p.physician, 'Pharmacie fictive du Parc, 514 555-0199',
         p.care_level, p.cpr, current_date - 200, p.mobility, p.diet, p.fall, p.wander, p.swallow, p.other,
         (SELECT id FROM users WHERE email = 'infirmiere@exemple.test')
  FROM (VALUES
    ('101', 'Pénicilline', 'Hypertension, arthrose des genoux', 'Dre Fictive Leduc, 514 555-0101', 'B', true, 'aid', NULL, true, false, false, NULL),
    ('102', NULL, 'Diabète de type 2', 'Dr Fictif Morin, 514 555-0102', 'C', false, 'autonomous', 'Diabétique, sans sucre ajouté', false, false, false, 'Surveiller les signes d’hypoglycémie'),
    ('103', 'Arachides, sulfamides', 'Maladie d’Alzheimer (stade modéré)', 'Dre Fictive Leduc, 514 555-0101', 'C', false, 'assisted', NULL, true, true, false, NULL),
    ('104', NULL, 'Insuffisance cardiaque', 'Dr Fictif Morin, 514 555-0102', 'B', true, 'wheelchair', 'Faible en sel', true, false, false, NULL),
    ('105', 'Latex', 'Parkinson', 'Dre Fictive Leduc, 514 555-0101', 'D', false, 'aid', 'Purée, liquides épaissis', true, false, true, 'Porte un appareil auditif (oreille droite)'),
    ('106', NULL, 'MPOC', 'Dr Fictif Morin, 514 555-0102', 'A', true, 'autonomous', NULL, false, false, false, NULL)
  ) AS p(room, allergies, diagnoses, physician, care_level, cpr, mobility, diet, fall, wander, swallow, other)
  JOIN residents r ON r.residence_id = '00000000-0000-4000-8000-000000000001' AND r.room = p.room;

  INSERT INTO medications (residence_id, resident_id, name, dose, route, times, as_needed, instructions, prescriber, start_date, created_by)
  SELECT r.residence_id, r.id, m.name, m.dose, m.route, m.times, m.prn, m.instructions, m.prescriber, current_date - 90,
         (SELECT id FROM users WHERE email = 'infirmiere@exemple.test')
  FROM (VALUES
    ('101', 'Ramipril 5 mg',          '1 comprimé',  'oral', '{08:00}'::text[],              false, NULL, 'Dre Fictive Leduc'),
    ('101', 'Acétaminophène 500 mg',  '2 comprimés', 'oral', '{}'::text[],                   true,  'Douleur aux genoux. Au plus 4 fois par 24 h.', 'Dre Fictive Leduc'),
    ('102', 'Metformine 500 mg',      '1 comprimé',  'oral', '{08:00,17:00}'::text[],        false, 'Avec le repas', 'Dr Fictif Morin'),
    ('103', 'Donépézil 10 mg',        '1 comprimé',  'oral', '{20:00}'::text[],              false, NULL, 'Dre Fictive Leduc'),
    ('103', 'Quétiapine 25 mg',       '1 comprimé',  'oral', '{}'::text[],                   true,  'Agitation importante en soirée. Aviser l’infirmière.', 'Dre Fictive Leduc'),
    ('104', 'Furosémide 40 mg',       '1 comprimé',  'oral', '{08:00}'::text[],              false, 'Peser le matin', 'Dr Fictif Morin'),
    ('104', 'Bisoprolol 2,5 mg',      '1 comprimé',  'oral', '{08:00,20:00}'::text[],        false, 'Retenir si pouls < 55', 'Dr Fictif Morin'),
    ('105', 'Lévodopa/carbidopa 100/25 mg', '1 comprimé', 'oral', '{08:00,12:00,17:00}'::text[], false, 'À heure fixe', 'Dre Fictive Leduc'),
    ('106', 'Salbutamol 100 mcg',     '2 inhalations', 'inhaled', '{}'::text[],              true,  'Essoufflement', 'Dr Fictif Morin'),
    ('106', 'Tiotropium 18 mcg',      '1 inhalation',  'inhaled', '{09:00}'::text[],         false, NULL, 'Dr Fictif Morin')
  ) AS m(room, name, dose, route, times, prn, instructions, prescriber)
  JOIN residents r ON r.residence_id = '00000000-0000-4000-8000-000000000001' AND r.room = m.room;

  -- Doses d'hier (toutes inscrites, un refus) et de ce matin (celles passées depuis plus de 2 h)
  INSERT INTO medication_administrations (residence_id, medication_id, resident_id, scheduled_for, recorded_at, given_at,
                                          outcome, reason, recorded_by)
  SELECT m.residence_id, m.id, m.resident_id, d.at, d.at + interval '5 minutes', d.at + interval '3 minutes',
         CASE WHEN m.name LIKE 'Donépézil%' AND d.day = 1 THEN 'refused' ELSE 'given' END,
         CASE WHEN m.name LIKE 'Donépézil%' AND d.day = 1 THEN 'Dit l’avoir déjà pris ; infirmière avisée' END,
         (SELECT id FROM users WHERE email = CASE WHEN t::time < '15:00' THEN 'prepose1@exemple.test' ELSE 'prepose3@exemple.test' END)
  FROM medications m
  JOIN residences res ON res.id = m.residence_id
  CROSS JOIN LATERAL unnest(m.times) AS t
  CROSS JOIN LATERAL (VALUES (1), (0)) AS dd(day)
  CROSS JOIN LATERAL (SELECT dd.day AS day,
                             (((now() AT TIME ZONE res.timezone)::date - dd.day) + t::time) AT TIME ZONE res.timezone AS at) AS d
  WHERE m.residence_id = '00000000-0000-4000-8000-000000000001' AND NOT m.as_needed
    AND d.at < now() - interval '2 hours';

  INSERT INTO medication_administrations (residence_id, medication_id, resident_id, scheduled_for, recorded_at, given_at,
                                          outcome, reason, recorded_by)
  SELECT m.residence_id, m.id, m.resident_id, NULL, now() - interval '20 hours', now() - interval '20 hours', 'given',
         'Douleur au genou droit, 6 sur 10', (SELECT id FROM users WHERE email = 'prepose1@exemple.test')
  FROM medications m WHERE m.residence_id = '00000000-0000-4000-8000-000000000001' AND m.name LIKE 'Acétaminophène%';

  -- Registre : une chute analysée et fermée, une chute en analyse, une erreur
  -- de médicament évitée (incident), un matériel défectueux
  INSERT INTO incidents (residence_id, year, number, resident_id, occurred_at, location, type, severity, description,
                         immediate_actions, consequences, family_notified_at, family_notified_whom, physician_notified_at,
                         declared_by, declared_at, status, analysis, preventive_measures, reviewed_by, closed_by, closed_at)
  SELECT '00000000-0000-4000-8000-000000000001', extract(year FROM (i.at AT TIME ZONE 'America/Toronto'))::int,
         coalesce((SELECT max(x.number) FROM incidents x WHERE x.residence_id = '00000000-0000-4000-8000-000000000001'
                     AND x.year = extract(year FROM (i.at AT TIME ZONE 'America/Toronto'))::int), 0)
           + row_number() OVER (PARTITION BY extract(year FROM (i.at AT TIME ZONE 'America/Toronto')) ORDER BY i.at),
         r.id, i.at, i.location, i.type, i.severity, i.description, i.actions, i.consequences,
         CASE WHEN i.family THEN i.at + interval '1 hour' END, CASE WHEN i.family THEN 'Fille (répondante)' END,
         CASE WHEN i.family THEN i.at + interval '30 minutes' END,
         (SELECT id FROM users WHERE email = i.declarer), i.at + interval '20 minutes', i.status, i.analysis, i.measures,
         CASE WHEN i.analysis IS NOT NULL THEN (SELECT id FROM users WHERE email = 'infirmiere@exemple.test') END,
         CASE WHEN i.status = 'closed' THEN (SELECT id FROM users WHERE email = 'responsable@exemple.test') END,
         CASE WHEN i.status = 'closed' THEN i.at + interval '3 days' END
  FROM (VALUES
    (now() - interval '40 days', '103', 'Chambre 103', 'fall', 'E1', 'Trouvée assise au sol près du lit, au lever, vers 6 h 10.',
     'Aide au relevé à deux, signes vitaux, examen sommaire par l’infirmière.', 'Rougeur à la hanche gauche, aucune douleur à la marche.', true,
     'prepose4@exemple.test', 'closed', 'S’est levée seule pour aller à la toilette ; veilleuse éteinte ; pantoufles hors de portée.',
     'Veilleuse allumée la nuit ; pantoufles au pied du lit ; tournée de 5 h 30 devancée.'),
    (now() - interval '2 days', '105', 'Salle à manger', 'fall', 'C', 'Glissé de sa chaise au dîner, assis au sol.',
     'Relevé avec l’aide de deux préposés, installé dans son fauteuil.', 'Aucune blessure visible.', true,
     'prepose1@exemple.test', 'reviewing', 'Chaise sans accoudoirs ; tremblements plus marqués en fin de dose.', NULL),
    (now() - interval '6 days', '102', 'Poste de soins', 'medication', 'B', 'Pilulier du midi préparé avec la Metformine d’un autre résident ; erreur vue avant la distribution.',
     'Pilulier refait, vérifié par l’infirmière.', NULL, false,
     'prepose2@exemple.test', 'declared', NULL, NULL),
    (now() - interval '1 day', NULL, 'Escalier B', 'equipment', 'A', 'Rampe de l’escalier B desserrée au deuxième palier.',
     'Escalier fermé avec un cône, entretien avisé.', NULL, false,
     'prepose3@exemple.test', 'declared', NULL, NULL)
  ) AS i(at, room, location, type, severity, description, actions, consequences, family, declarer, status, analysis, measures)
  LEFT JOIN residents r ON r.residence_id = '00000000-0000-4000-8000-000000000001' AND r.room = i.room;

  RAISE NOTICE '[seed] dossier de santé fictif chargé';
END
$seed$;
