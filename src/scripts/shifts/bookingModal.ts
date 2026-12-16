// Биндинг кнопок открытия модалки бронирования + заполнение данных смены.
// Вся логика валидации/сабмита формы — внутри ShiftBookModal.astro (self-contained).
export function initBookingModal(): void {
  const bookModal = document.getElementById('shiftBookModal') as HTMLDialogElement | null;
  if (!bookModal) return;
  const bookShiftBlock = bookModal.querySelector<HTMLElement>('[data-book-shift-block]');
  const bookName = bookModal.querySelector('[data-book-shift-name]');
  const bookDates = bookModal.querySelector('[data-book-shift-dates]');
  const bookDuration = bookModal.querySelector('[data-book-shift-duration]');
  const bookPrice = bookModal.querySelector('[data-book-shift-price]');

  document.querySelectorAll('[data-shift-book]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const el = btn as HTMLElement;
      const name = el.dataset.shiftBookName || '';
      const price = el.dataset.shiftBookPrice || '';
      const mode = el.dataset.shiftMode || (el.dataset.shiftWaitlist === 'true' ? 'waitlist' : 'book');
      const pick = el.dataset.shiftBookPick || '';
      if (bookName) bookName.textContent = name;
      if (bookDates) bookDates.textContent = el.dataset.shiftBookDates || '';
      if (bookDuration) bookDuration.textContent = el.dataset.shiftBookDuration || '';
      if (bookPrice) {
        bookPrice.textContent = price;
        bookPrice.classList.toggle('hidden', !price);
      }
      if (bookShiftBlock) bookShiftBlock.classList.toggle('hidden', !name);
      (bookModal as HTMLElement).dataset.waitlist = mode === 'waitlist' ? 'true' : 'false';
      (bookModal as HTMLElement).dataset.mode = mode;
      if (pick) (bookModal as HTMLElement).dataset.pickedShift = pick;
      else delete (bookModal as HTMLElement).dataset.pickedShift;
      bookModal.showModal();
      const goal = mode === 'preregister'
        ? 'summer_preregister_click'
        : mode === 'waitlist' ? 'waitlist_click' : 'shift_book_click';
      (window as any).trackGoal?.(goal, { shift: pick || name }, 500);
    });
  });
}
