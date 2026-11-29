from fastapi import FastAPI, Request
import uvicorn
import logging

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] VNF-FIREWALL: %(message)s")
logger = logging.getLogger("vnf_firewall")

app = FastAPI(title="VNF Mock Firewall Agent", version="1.0")
blocked_ips = set()

@app.post("/firewall/block")
async def block_traffic(request: Request):
    try:
        body = await request.json()
    except Exception:
        body = {}

    target_ip = body.get("target") or body.get("ip") or body.get("sourceIp") or "unknown_target"
    blocked_ips.add(target_ip)
    logger.warning(f"🚨 [FIREWALL ENFORCED] Traffic blocked for target: {target_ip}")
    return {"status": "SUCCESS", "message": f"Blocked {target_ip}", "activeBlockedCount": len(blocked_ips)}

@app.post("/firewall/unblock")
async def unblock_traffic(request: Request):
    try:
        body = await request.json()
    except Exception:
        body = {}

    target_ip = body.get("target") or body.get("ip") or body.get("sourceIp")
    if target_ip in blocked_ips:
        blocked_ips.remove(target_ip)
    logger.info(f"✅ [FIREWALL UNBLOCKED] Target unblocked: {target_ip}")
    return {"status": "SUCCESS", "message": f"Unblocked {target_ip}", "activeBlockedCount": len(blocked_ips)}

@app.get("/firewall/rules")
async def get_active_rules():
    return {"blockedIps": list(blocked_ips), "totalBlocked": len(blocked_ips)}

if __name__ == "__main__":
    print("Starting VNF Firewall Mock Agent on http://localhost:8085 ...")
    uvicorn.run(app, host="0.0.0.0", port=8085)