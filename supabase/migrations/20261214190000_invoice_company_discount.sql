-- A company's agreed discount shows on its invoices (MD, 14 Dec 2026):
-- CEVR gets 10% off the fares. Subtotal (fares) - discount, then VAT on
-- what is left. Invoices already issued keep their amounts (discount 0).

alter table public.business_invoices add column if not exists discount_pct numeric not null default 0;
alter table public.business_invoices add column if not exists discount_amount numeric not null default 0;

CREATE OR REPLACE FUNCTION issue_business_invoice(p_client uuid, p_from date, p_to date, p_trip_ids bigint[], p_notes text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_today date := (now() AT TIME ZONE 'Africa/Kigali')::date;
  v_client business_clients%ROWTYPE;
  v_set invoice_settings%ROWTYPE;
  v_bad text;
  v_lines jsonb;
  v_sub numeric;
  v_km numeric;
  v_n int;
  v_vat numeric;
  v_pct numeric;
  v_disc numeric;
  v_id uuid;
  v_number text;
BEGIN
  IF NOT can_bill() THEN RAISE EXCEPTION 'Only Finance or the MD can issue invoices'; END IF;
  SELECT * INTO v_client FROM business_clients WHERE id = p_client;
  IF NOT FOUND THEN RAISE EXCEPTION 'Company not found'; END IF;
  IF p_to < p_from THEN RAISE EXCEPTION 'The period ends before it starts'; END IF;
  IF COALESCE(array_length(p_trip_ids, 1), 0) = 0 THEN RAISE EXCEPTION 'Choose at least one trip'; END IF;
  SELECT * INTO v_set FROM invoice_settings WHERE id;

  PERFORM 1 FROM business_client_trips WHERE trip_id = ANY (p_trip_ids) FOR UPDATE;
  SELECT string_agg('#' || x, ', ') INTO v_bad FROM unnest(p_trip_ids) x
    WHERE NOT EXISTS (
      SELECT 1 FROM business_client_trips ct JOIN platform_trips t ON t.id = ct.trip_id
      WHERE ct.trip_id = x AND ct.client_id = p_client AND ct.invoice_id IS NULL AND ct.status = 'verified' AND t.status = 'completed');
  IF v_bad IS NOT NULL THEN RAISE EXCEPTION 'These trips are not this company''s verified, completed, un-invoiced trips: %', v_bad; END IF;

  SELECT jsonb_agg(jsonb_build_object(
      'trip_id', t.id, 'date', COALESCE(t.started_at, t.created_at), 'completed_at', t.completed_at,
      'rider', t.rider_name, 'rider_phone', t.rider_phone,
      'from', t.pickup_address, 'to', t.destination_address,
      'driver', t.driver_name, 'plate', t.vehicle_plate, 'vehicle_type', t.vehicle_type,
      'km', COALESCE(t.actual_distance_km, t.estimated_distance_km), 'minutes', COALESCE(t.actual_duration_minutes, t.estimated_duration_minutes),
      'waiting_minutes', t.waiting_minutes, 'waiting_fee', t.waiting_fee, 'extras', t.extras_total,
      'extra_items', COALESCE(t.raw->'extra_costs', '[]'::jsonb), 'fare', t.total_fare,
      'added_by', (SELECT full_name FROM profiles WHERE id = ct.added_by), 'verified_by', (SELECT full_name FROM profiles WHERE id = ct.verified_by)
    ) ORDER BY COALESCE(t.started_at, t.created_at)),
    COALESCE(sum(t.total_fare), 0), COALESCE(sum(COALESCE(t.actual_distance_km, t.estimated_distance_km)), 0), count(*)
  INTO v_lines, v_sub, v_km, v_n
  FROM platform_trips t JOIN business_client_trips ct ON ct.trip_id = t.id WHERE t.id = ANY (p_trip_ids);

  -- The company's agreed discount comes off the fares, before VAT.
  v_pct := COALESCE(v_client.fare_discount_pct, 0);
  v_disc := round(round(v_sub) * v_pct / 100);
  v_vat := round((round(v_sub) - v_disc) * v_set.vat_rate);
  v_number := 'KR-INV-' || to_char(v_today, 'YYYY') || '-' || lpad(nextval('business_invoice_seq')::text, 4, '0');

  INSERT INTO business_invoices (number, client_id, period_from, period_to, issue_date, due_date, trip_count, distance_km, subtotal, discount_pct, discount_amount, vat_rate, vat_amount, total, snapshot, notes)
  VALUES (v_number, p_client, p_from, p_to, v_today, v_today + v_client.payment_terms_days, v_n, round(v_km, 1), round(v_sub), v_pct, v_disc, v_set.vat_rate, v_vat, round(v_sub) - v_disc + v_vat,
    jsonb_build_object('lines', v_lines, 'client', to_jsonb(v_client) - 'created_by' - 'created_at' - 'updated_at', 'issuer', to_jsonb(v_set) - 'updated_by' - 'updated_at' - 'id'),
    NULLIF(trim(p_notes), ''))
  RETURNING id INTO v_id;
  UPDATE business_client_trips SET invoice_id = v_id WHERE trip_id = ANY (p_trip_ids);
  RETURN v_id;
END $$;

revoke execute on function public.issue_business_invoice(uuid, date, date, bigint[], text) from public, anon;
grant execute on function public.issue_business_invoice(uuid, date, date, bigint[], text) to authenticated;
