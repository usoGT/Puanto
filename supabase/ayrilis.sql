-- Puanto çalışan ayrılış tarihi (hesap.sql'den SONRA çalıştırılır; tekrar çalıştırmak güvenlidir).
-- Çalışanın işe giriş (start_date) ve işten ayrılış (end_date) tarihleri arasındaki günlere puantaj girilir;
-- sınır uygulamada denetlenir. Bu dosya yalnızca sütunu ekler, hiçbir veriyi değiştirmez.
alter table public.employees add column if not exists end_date date;
