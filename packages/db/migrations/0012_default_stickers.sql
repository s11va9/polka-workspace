-- F-011 extension: attribute stickers are available by default; no task values are invented.
ALTER TABLE task_field_definitions DROP CONSTRAINT task_field_definitions_type_check;
ALTER TABLE task_field_definitions ADD CONSTRAINT task_field_definitions_type_check CHECK(type IN ('text','number','date','select','multiselect','person','checkbox','url','sprint'));
ALTER TABLE task_field_definitions DROP CONSTRAINT task_field_definitions_check;
ALTER TABLE task_field_definitions ADD CONSTRAINT task_field_definitions_options_check CHECK(jsonb_typeof(options)='array' AND jsonb_array_length(options)<=100 AND (jsonb_array_length(options)=0 OR type IN ('select','multiselect','sprint')));
CREATE FUNCTION initialize_task_stickers(org uuid,proj uuid,creator uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE item record; pos integer; active_n integer; total_n integer;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('polka:task-fields:'||proj::text,0));
 FOR item IN SELECT * FROM (VALUES
 ('Сложность','select','[{"label":"Простая","color":"green"},{"label":"Средняя","color":"yellow"},{"label":"Сложная","color":"red"}]'::jsonb),
 ('Текст','text','[]'::jsonb),('Число','number','[]'::jsonb),('Спринт','sprint','[]'::jsonb)
 ) AS defaults(name,type,options) LOOP
  SELECT count(*) FILTER(WHERE archived_at IS NULL),count(*) INTO active_n,total_n FROM task_field_definitions WHERE project_id=proj;
  IF active_n>=50 OR total_n>=100 THEN CONTINUE; END IF;
  -- Keep a user's identically named field, including an archived one: never resurrect or overwrite it.
  IF EXISTS(SELECT 1 FROM task_field_definitions WHERE project_id=proj AND lower(name)=lower(item.name)) THEN CONTINUE; END IF;
  SELECT coalesce(max(position)+1,0) INTO pos FROM task_field_definitions WHERE project_id=proj;
  INSERT INTO task_field_definitions(id,organization_id,project_id,name,type,options,show_on_card,position,created_by)
  VALUES(gen_random_uuid(),org,proj,item.name,item.type,
    coalesce((SELECT jsonb_agg(value||jsonb_build_object('id',gen_random_uuid(),'archived',false)) FROM jsonb_array_elements(item.options)),'[]'::jsonb),true,pos,creator);
 END LOOP;
END $$;
SELECT initialize_task_stickers(organization_id,id,NULL) FROM projects WHERE archived_at IS NULL ORDER BY id;
