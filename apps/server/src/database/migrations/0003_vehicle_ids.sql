-- Retain ownership, HP, upgrades and order; historical race records keep old IDs.
UPDATE afterlight_player_vehicles
SET vehicle_id = CASE vehicle_id
  WHEN 'm3' THEN 'm3-g80'
  WHEN '350z' THEN '370z'
  WHEN 'supra' THEN '911-gt3-rs-992'
END
WHERE vehicle_id IN ('m3', '350z', 'supra');
--> statement-breakpoint
-- A repeated garage command under the replacement ID must not charge again.
UPDATE afterlight_event_receipts
SET receipt = jsonb_set(receipt, '{command,vehicleId}', to_jsonb(CASE receipt #>> '{command,vehicleId}'
  WHEN 'm3' THEN 'm3-g80'
  WHEN '350z' THEN '370z'
  WHEN 'supra' THEN '911-gt3-rs-992'
END))
WHERE receipt #>> '{command,vehicleId}' IN ('m3', '350z', 'supra');