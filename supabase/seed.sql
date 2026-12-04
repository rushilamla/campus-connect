-- Development only. Production rules must use verified campus formats.
insert into public.email_rules(pattern,role) values
  ('%@students.example.edu','student'),('%@staff.example.edu','staff')
on conflict(pattern) do nothing;
