import os, re
# 统计 Echo 项目现状
def count(f, pat=None):
    if not os.path.exists(f): return None
    t=open(f,encoding="utf-8").read()
    return len(re.findall(pat,t)) if pat else t.count("\n")

print("="*58)
print("Echo 语伴 现状")
print("="*58)
files={
 "场景 scenarios.js":("server/src/scenarios.js", r"id:\s*'"),
 "听力 listening.js":("server/src/listening.js", r"id:\s*'"),
 "词库 vocab.js":("server/src/vocab.js", r"w:\s*'"),
 "词域 vocab-domains.js":("server/src/vocab-domains.js", r"w:\s*'"),
 "方案 plans.js":("server/src/plans.js", r"title:\s*'"),
}
for name,(f,pat) in files.items():
    n=count(f,pat)
    print(f"  {name:<24} {n if n is not None else '缺失'}")
print()
views=os.listdir("web/src/views") if os.path.exists("web/src/views") else []
print(f"  前端页面 {len(views)} 个")
