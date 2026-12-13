-- The roaster's page was first kept with each recipe; it belongs to the
-- shared coffee. Give each coffee that has none the page of its newest
-- recipe that has one (public https addresses only).
UPDATE `brewables` SET `page_url` = (
  SELECT json_extract(b.`coffee`, '$.pageUrl') FROM `branches` b
  WHERE b.`brewable_id` = `brewables`.`id`
    AND json_extract(b.`coffee`, '$.pageUrl') LIKE 'https://%'
  ORDER BY b.`updated_at` DESC LIMIT 1
) WHERE `page_url` IS NULL;
