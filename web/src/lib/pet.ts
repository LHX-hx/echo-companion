// 桌宠已统一为鲸鱼娘（public/whale-musume.html 的精灵动画）。
// 这里剩下的立绘素材只给聊天页消息旁的小圆头像用。

export interface PetLook {
  chibi: string
  body: string
  cheek: string
  emoji: string
}

const BASE = '/pet'

/** 从角色卡里取头像素材（后端 personas.js 的 pet 字段可覆盖） */
export function petLookOf(companion: any): PetLook {
  const pet = companion?.pet || {}

  return {
    chibi: pet.chibi || `${BASE}/pet-chibi.png`,
    body: pet.body || '#6E7FD6',
    cheek: pet.cheek || '#FFB3C7',
    emoji: companion?.emoji || '🐱',
  }
}
