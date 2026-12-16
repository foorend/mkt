import { test } from 'node:test';
import assert from 'node:assert/strict';
import { areaForms, typeForms, keywords, intro } from './keyword.js';

test('동·역 이름은 줄인 말도 같이', () => {
  assert.deepEqual(areaForms('성수동, 뚝섬역, 서울숲'), ['성수동', '성수', '뚝섬역', '뚝섬', '서울숲']);
  assert.deepEqual(areaForms('동'), ['동']); // 한 글자는 줄이지 않음
});

test('업종은 띄어쓰기·붙여쓰기·짧은 말', () => {
  assert.deepEqual(typeForms('브런치 카페'), ['브런치 카페', '브런치카페', '카페', '브런치']);
  assert.deepEqual(typeForms('국밥'), ['국밥']);
});

test('묶음별 조합, 빈 묶음은 빠짐', () => {
  const g = Object.fromEntries(keywords({ name: '오늘팬', areas: '성수동', type: '브런치 카페', menus: '리코타 팬케이크', situations: ['데이트'] }));
  assert.ok(g['동네 + 업종'].includes('성수 브런치 카페'));
  assert.ok(g['동네 + 메뉴'].includes('성수동 리코타 팬케이크'));
  assert.deepEqual(g['동네 + 상황'], ['성수동 데이트 카페', '성수 데이트 카페']);
  assert.ok(g['가게 이름'].includes('성수동 오늘팬'));
  const empty = Object.fromEntries(keywords({ areas: '성수동', type: '카페' }));
  assert.equal(empty['동네 + 메뉴'], undefined);
  assert.equal(empty['가게 이름'], undefined);
});

test('소개글에 동네·업종·메뉴가 들어감', () => {
  assert.equal(intro({ name: '오늘팬', areas: '성수동, 서울숲', type: '브런치 카페', menus: '리코타 팬케이크', situations: ['데이트'] }),
    '성수동, 서울숲 근처에 있는 브런치 카페 오늘팬입니다. 대표 메뉴는 리코타 팬케이크입니다. 데이트에 들르기 좋습니다.');
  assert.equal(intro({ areas: '', type: '카페' }), '');
});
