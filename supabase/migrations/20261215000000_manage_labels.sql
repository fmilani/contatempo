-- Labels can be renamed, recoloured and deleted, from the Labels page.
--
-- Deleting a label keeps every entry and its time. Where the label sat in a description, as
-- `#<label:id>`, it becomes the label's name as plain text, `#name`, so the entry still says what
-- it was, and the label can be made again. The link rows go with the label, as before.
--
-- Making a label joins the entries that say `#name` as plain text, like those a deleted label
-- left: the text becomes the label again, and the entry gets its link. A label made under a name
-- the text uses is the one it meant, so a deleted label comes back on its entries, even after its
-- Undo is gone. A rename does the same for the new name.

-- The pattern for `#name` as plain text, in any case, and not as the start of a longer word:
-- `#fix` but not `#fixed` or `#fix_it`. Everything but letters and digits is escaped, so a name
-- like `c++` or `a.b` matches only itself.
create function public.label_text_pattern(p_name text)
returns text
language sql
immutable
set search_path = ''
as $$
  select '#' || regexp_replace(p_name, '([^[:alnum:]])', '\\\1', 'g') || '(?![[:alnum:]_])'
$$;

-- Joins the signed-in user's entries that say the label's name as plain text to the label.
create function public.join_label_text(p_label_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_name text;
  v_pattern text;
begin
  select name into v_name from public.labels where id = p_label_id and user_id = auth.uid();
  if v_name is null then
    raise exception 'That label no longer exists.' using errcode = 'P0002';
  end if;
  v_pattern := public.label_text_pattern(v_name);

  -- Only entries whose new text still fits.
  with joined as (
    update public.time_entries
    set description = regexp_replace(description, v_pattern, '#<label:' || p_label_id || '>', 'gi')
    where user_id = auth.uid()
      and description ~* v_pattern
      and char_length(regexp_replace(description, v_pattern, '#<label:' || p_label_id || '>', 'gi')) <= 500
    returning id
  )
  insert into public.time_entry_labels (entry_id, label_id)
  select id, p_label_id from joined
  on conflict do nothing;
end;
$$;

-- Makes a label, and joins the entries that name it as text. Called instead of an insert, so the
-- joining can't be forgotten.
create function public.create_label(p_id uuid, p_name text, p_color text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  insert into public.labels (id, name, color) values (p_id, p_name, p_color);
  perform public.join_label_text(p_id);
end;
$$;

-- Renames or recolours a label. Every entry shows the change at once, since descriptions point
-- to the label's id. A new name joins the entries that say it as text.
create function public.update_label(p_id uuid, p_name text, p_color text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_old text;
begin
  select name into v_old from public.labels where id = p_id and user_id = auth.uid();
  if v_old is null then
    raise exception 'That label no longer exists.' using errcode = 'P0002';
  end if;
  update public.labels set name = p_name, color = p_color where id = p_id and user_id = auth.uid();
  if lower(v_old) <> lower(p_name) then
    perform public.join_label_text(p_id);
  end if;
end;
$$;

-- Deletes a label. Its entries keep their time, and say `#name` as plain text where it was.
create function public.delete_label(p_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_name text;
begin
  select name into v_name from public.labels where id = p_id and user_id = auth.uid();
  if v_name is null then
    return;
  end if;
  update public.time_entries
  set description = replace(description, '#<label:' || p_id || '>', '#' || v_name)
  where user_id = auth.uid()
    and description like '%#<label:' || p_id || '>%';
  delete from public.labels where id = p_id and user_id = auth.uid();
end;
$$;

revoke all on function public.label_text_pattern(text) from public, anon;
revoke all on function public.join_label_text(uuid) from public, anon;
revoke all on function public.create_label(uuid, text, text) from public, anon;
revoke all on function public.update_label(uuid, text, text) from public, anon;
revoke all on function public.delete_label(uuid) from public, anon;
grant execute on function public.label_text_pattern(text) to authenticated;
grant execute on function public.join_label_text(uuid) to authenticated;
grant execute on function public.create_label(uuid, text, text) to authenticated;
grant execute on function public.update_label(uuid, text, text) to authenticated;
grant execute on function public.delete_label(uuid) to authenticated;
