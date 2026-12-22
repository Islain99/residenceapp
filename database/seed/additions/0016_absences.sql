-- =====================================================================
-- additions/0016_absences.sql — Données FICTIVES des absences (migration
-- 0016) : droits de vacances, une période bloquée, des demandes en attente,
-- un quart offert à l'équipe, un quart à combler, un remplacement confirmé
-- automatiquement, et un peu d'historique.
--
-- Chargé après seed.sql (base neuve), ou seul sur une base de démonstration
-- déjà en place (npm run db:setup avec SEED_DEMO=true). Sans effet si :
--   * la résidence fictive des Érables n'existe pas (base réelle) ;
--   * elle a déjà des droits de vacances (chargé une fois seulement).
-- Les dates suivent l'horaire de démonstration (semaine en cours et suivante).
-- =====================================================================

DO $seed$
DECLARE
  res     constant uuid := '00000000-0000-4000-8000-000000000001';
  resp    uuid := (SELECT id FROM users WHERE email = 'responsable@exemple.test');
  p1      uuid := (SELECT id FROM users WHERE email = 'prepose1@exemple.test');
  p2      uuid := (SELECT id FROM users WHERE email = 'prepose2@exemple.test');
  p3      uuid := (SELECT id FROM users WHERE email = 'prepose3@exemple.test');
  p4      uuid := (SELECT id FROM users WHERE email = 'prepose4@exemple.test');
  nurse   uuid := (SELECT id FROM users WHERE email = 'infirmiere@exemple.test');
  year0   date := CASE WHEN current_date >= make_date(extract(year FROM current_date)::int, 5, 1)
                       THEN make_date(extract(year FROM current_date)::int, 5, 1)
                       ELSE make_date(extract(year FROM current_date)::int - 1, 5, 1) END;
  week2   date := date_trunc('week', now())::date + 7;
  s       record;
  a       uuid;
  o       uuid;
  r       uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM residences WHERE id = res)
     OR EXISTS (SELECT 1 FROM vacation_entitlements WHERE residence_id = res) THEN
    RAISE NOTICE '[seed] absences fictives : rien à faire';
    RETURN;
  END IF;

  -- Droits annuels (année de référence du 1er mai) et un ajustement
  INSERT INTO vacation_entitlements (residence_id, user_id, year_start, days, set_by)
  SELECT res, u.id, year0, CASE u.email WHEN 'prepose4@exemple.test' THEN 20 WHEN 'infirmiere@exemple.test' THEN 20
                                       WHEN 'prepose2@exemple.test' THEN 15 ELSE 10 END, resp
  FROM users u WHERE u.residence_id = res AND u.role IN ('prepose', 'infirmiere');
  INSERT INTO vacation_adjustments (residence_id, user_id, year_start, days, reason, created_by)
  VALUES (res, p2, year0, 2, 'Report de l’an dernier', resp);

  -- Période bloquée : les Fêtes
  INSERT INTO absence_blackouts (residence_id, start_date, end_date, label, created_by)
  VALUES (res, make_date(extract(year FROM current_date)::int, 12, 20), make_date(extract(year FROM current_date)::int + 1, 1, 3),
          'Fêtes de fin d’année', resp);

  -- Historique : vacances prises il y a environ six semaines ; congé refusé
  INSERT INTO absences (residence_id, user_id, type, start_date, end_date, status, requested_by, requested_at,
                        decided_by, decided_at, vacation_days)
  VALUES (res, p1, 'vacation', current_date - 42, current_date - 40, 'approved', p1, now() - interval '70 days',
          resp, now() - interval '68 days', 3);
  INSERT INTO absences (residence_id, user_id, type, start_date, end_date, comment, status, requested_by, requested_at,
                        decided_by, decided_at, decision_comment)
  VALUES (res, p2, 'personal', current_date - 60, current_date - 60, 'Déménagement', 'refused', p2, now() - interval '65 days',
          resp, now() - interval '64 days', 'Déjà deux absences ce jour-là ; pouvez-vous choisir une autre date ?');

  -- En attente : vacances la fin de semaine prochaine (préavis court) ; formation le mois prochain
  INSERT INTO absences (residence_id, user_id, type, start_date, end_date, comment, requested_by, requested_at, vacation_days, short_notice)
  VALUES (res, p2, 'vacation', week2 + 4, week2 + 6, 'Mariage de ma sœur', p2, now() - interval '3 hours',
          (SELECT count(DISTINCT work_date) FROM shifts WHERE user_id = p2 AND cancelled_at IS NULL AND work_date BETWEEN week2 + 4 AND week2 + 6),
          true);
  INSERT INTO absences (residence_id, user_id, type, start_date, end_date, comment, requested_by, requested_at)
  VALUES (res, nurse, 'training', current_date + 30, current_date + 31, 'Formation PDSB', nurse, now() - interval '1 day');

  -- Maladie signalée (appliquée d'office) : prochain quart du préposé 3, à combler
  SELECT id, work_date INTO s FROM shifts
  WHERE user_id = p3 AND cancelled_at IS NULL AND work_date > current_date ORDER BY work_date LIMIT 1;
  IF FOUND THEN
    INSERT INTO absences (residence_id, user_id, type, start_date, end_date, requested_by, requested_at, status, decided_at)
    VALUES (res, p3, 'sick', s.work_date, s.work_date, p3, now() - interval '20 minutes', 'approved', now() - interval '20 minutes')
    RETURNING id INTO a;
    INSERT INTO absence_shifts (residence_id, absence_id, shift_id) VALUES (res, a, s.id);
  END IF;

  -- Congé personnel inscrit par la responsable : quart (de nuit) offert à
  -- l'équipe, le préposé 1 s'est dit disponible
  SELECT id, work_date INTO s FROM shifts
  WHERE user_id = p4 AND cancelled_at IS NULL AND work_date > current_date + 1 ORDER BY work_date LIMIT 1;
  IF FOUND THEN
    INSERT INTO absences (residence_id, user_id, type, start_date, end_date, comment, requested_by, requested_at, status, decided_by, decided_at)
    VALUES (res, p4, 'personal', s.work_date, s.work_date, 'Rendez-vous chez le notaire', resp, now() - interval '2 days', 'approved', resp, now() - interval '2 days')
    RETURNING id INTO a;
    INSERT INTO absence_shifts (residence_id, absence_id, shift_id, status) VALUES (res, a, s.id, 'offered');
    INSERT INTO shift_offers (residence_id, shift_id, role, message, offered_by, offered_at)
    VALUES (res, s.id, 'prepose', 'Quart de nuit à combler, merci !', resp, now() - interval '2 days') RETURNING id INTO o;
    INSERT INTO shift_offer_responses (residence_id, offer_id, user_id, available, responded_at)
    VALUES (res, o, p1, true, now() - interval '1 day');
  END IF;

  -- Imprévu du préposé 1 : remplacé par le préposé 3 (en congé ce jour-là),
  -- confirmé automatiquement. Dans la semaine en cours seulement : la
  -- semaine suivante reste libre pour les essais (et les tests, quel que
  -- soit le jour où ils tournent)
  SELECT sh.id, sh.work_date, sh.shift_type_id, sh.start_time, sh.end_time INTO s FROM shifts sh
  WHERE sh.user_id = p1 AND sh.cancelled_at IS NULL AND sh.work_date > current_date
    AND sh.work_date < date_trunc('week', current_date)::date + 7
    AND NOT EXISTS (SELECT 1 FROM shifts x WHERE x.user_id = p3 AND x.work_date = sh.work_date AND x.cancelled_at IS NULL)
  ORDER BY sh.work_date LIMIT 1;
  IF FOUND THEN
    INSERT INTO absences (residence_id, user_id, type, start_date, end_date, requested_by, requested_at, status, decided_by, decided_at)
    VALUES (res, p1, 'unforeseen', s.work_date, s.work_date, resp, now() - interval '5 hours', 'approved', resp, now() - interval '5 hours')
    RETURNING id INTO a;
    INSERT INTO shifts (residence_id, user_id, shift_type_id, work_date, start_time, end_time, notes, created_by, replaces_shift_id, auto_confirmed)
    VALUES (res, p3, s.shift_type_id, s.work_date, s.start_time, s.end_time, 'Remplacement', resp, s.id, true)
    RETURNING id INTO r;
    INSERT INTO shift_offers (residence_id, shift_id, role, offered_by, offered_at, closed_at, closed_reason)
    VALUES (res, s.id, 'prepose', resp, now() - interval '5 hours', now() - interval '1 hour', 'filled') RETURNING id INTO o;
    INSERT INTO shift_offer_responses (residence_id, offer_id, user_id, available, responded_at, confirmed_at)
    VALUES (res, o, p3, true, now() - interval '4 hours', now() - interval '1 hour');
    INSERT INTO absence_shifts (residence_id, absence_id, shift_id, status, replacement_shift_id, covered_at)
    VALUES (res, a, s.id, 'covered', r, now() - interval '1 hour');
  END IF;

  RAISE NOTICE '[seed] absences fictives : droits de vacances, période bloquée, demandes et remplacements';
END
$seed$;
