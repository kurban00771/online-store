const menuBtn = document.querySelector('.menu__btn');
const menuList = document.querySelector('.menu__list');

if (menuBtn && menuList) {
  menuBtn.addEventListener('click', () => {
    menuBtn.classList.toggle('menu__btn--active');
    menuList.classList.toggle('menu--active');
    document.body.classList.toggle('no-scroll');
  });

  menuList.querySelectorAll('.menu__link').forEach((link) => {
    link.addEventListener('click', () => {
      menuBtn.classList.remove('menu__btn--active');
      menuList.classList.remove('menu--active');
      document.body.classList.remove('no-scroll');
    });
  });
}