/**
 * Tarayıcının ekran geçişi kullanılabilir mi (karar #117). Safari motorunda sayfa, geçiş sürerken pencere boyu değişince ya da sipariş
 * verilince kapanıyordu; orada ekranlar geçişsiz değişir. iPhone'daki bütün tarayıcılar aynı motoru kullanır.
 */
export const canViewTransition = 'startViewTransition' in document && !navigator.vendor.startsWith('Apple')
