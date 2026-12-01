// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Disposable security experiment. Not a replacement for the deployed registry.
/// No upgrade, scope expansion, transfers, legacy registration, or unhalt function.
contract DisposableCutoverRegistry {
    bytes32 public constant DOMAIN_TYPEHASH = keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");
    bytes32 public constant PERMIT_TYPEHASH = keccak256("Registration(bytes32 releaseId,bytes32 productIdHash,bytes32 productHash,address wallet,bytes32 nonce,uint64 validAfter,uint64 expiresAt)");
    uint256 private constant HALF_ORDER = 0x7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a0;
    address public immutable securityReviewer;
    address public immutable operationsReviewer;
    address public immutable projectOwner;
    address public immutable haltOperator;
    bytes32 public immutable releaseId;
    uint64 public immutable startsAt;
    uint64 public immutable endsAt;
    bytes32 public immutable DOMAIN_SEPARATOR;
    bool public halted;
    uint256 public registeredCount;
    struct Scope { address wallet; bytes32 productHash; }
    struct Product { bytes32 productHash; address owner; uint64 registeredAt; }
    mapping(bytes32 => Scope) public scope;
    mapping(bytes32 => Product) public products;
    mapping(bytes32 => bool) public usedNonce;
    event PilotRegistered(bytes32 indexed productIdHash,address indexed wallet,bytes32 indexed nonce,bytes32 productHash,bytes32 releaseId,uint64 expiresAt,uint64 registeredAt);
    event PilotHalted(address indexed operator,uint64 timestamp);
    constructor(address[3] memory reviewers,address operator,bytes32 release,uint64 start,uint64 end,
        bytes32[] memory ids,bytes32[] memory hashes,address[] memory wallets) {
        require(block.chainid == 31337,"Disposable chain only");
        require(release != bytes32(0) && operator != address(0),"Invalid identity");
        require(start >= block.timestamp && end > start && end-start <= 1 days,"Invalid pilot window");
        require(reviewers[0]!=address(0) && reviewers[1]!=address(0) && reviewers[2]!=address(0) &&
            reviewers[0]!=reviewers[1] && reviewers[0]!=reviewers[2] && reviewers[1]!=reviewers[2] &&
            operator!=reviewers[0] && operator!=reviewers[1] && operator!=reviewers[2],"Distinct authorities required");
        require(ids.length>0 && ids.length<=5 && ids.length==hashes.length && ids.length==wallets.length,"Invalid scope size");
        address first; address second;
        for(uint256 j=0;j<ids.length;j++){
            address w=wallets[j];
            require(w!=address(0) && w!=operator && w!=reviewers[0] && w!=reviewers[1] && w!=reviewers[2],"Invalid scope wallet");
            require(ids[j]!=bytes32(0) && hashes[j]!=bytes32(0) && scope[ids[j]].wallet==address(0),"Invalid product scope");
            if(first==address(0))first=w;
            else if(w!=first && second==address(0))second=w;
            else require(w==first || w==second,"Too many accounts");
            for(uint256 k=0;k<j;k++)require(hashes[k]!=hashes[j],"Duplicate product hash");
            scope[ids[j]]=Scope(w,hashes[j]);
        }
        securityReviewer=reviewers[0];operationsReviewer=reviewers[1];projectOwner=reviewers[2];
        haltOperator=operator;releaseId=release;startsAt=start;endsAt=end;
        DOMAIN_SEPARATOR=keccak256(abi.encode(DOMAIN_TYPEHASH,keccak256("ChainTrace Disposable Cutover"),keccak256("1"),block.chainid,address(this)));
    }
    function halt() external {
        require(msg.sender==haltOperator && !halted,"Halt denied");
        halted=true;emit PilotHalted(msg.sender,uint64(block.timestamp));
    }
    function recover(bytes32 digest,bytes calldata sig) private pure returns(address signer){
        require(sig.length==65,"Invalid signature");
        bytes32 r;bytes32 s;uint8 v;
        assembly { r:=calldataload(sig.offset) s:=calldataload(add(sig.offset,32)) v:=byte(0,calldataload(add(sig.offset,64))) }
        require(uint256(s)>0 && uint256(s)<=HALF_ORDER && (v==27 || v==28),"Invalid signature");
        signer=ecrecover(digest,v,r,s);
        require(signer!=address(0),"Invalid signer");
    }
    function registerAuthorized(bytes32 id,bytes32 productHash,bytes32 nonce,uint64 validAfter,uint64 expiresAt,bytes[3] calldata signatures) external {
        require(block.chainid==31337 && !halted,"Pilot disabled");
        require(validAfter>=startsAt && expiresAt<=endsAt && expiresAt>validAfter && expiresAt-validAfter<=5 minutes &&
            block.timestamp>=validAfter && block.timestamp<expiresAt,"Authorization expired or not yet valid");
        Scope memory s=scope[id];
        require(s.wallet==msg.sender && s.productHash==productHash && productHash!=bytes32(0),"Scope denied");
        require(nonce!=bytes32(0) && !usedNonce[nonce] && products[id].owner==address(0) && registeredCount<5,"Replay or duplicate");
        bytes32 structHash=keccak256(abi.encode(PERMIT_TYPEHASH,releaseId,id,productHash,msg.sender,nonce,validAfter,expiresAt));
        bytes32 digest=keccak256(abi.encodePacked("\x19\x01",DOMAIN_SEPARATOR,structHash));
        require(recover(digest,signatures[0])==securityReviewer && recover(digest,signatures[1])==operationsReviewer && recover(digest,signatures[2])==projectOwner,"Reviewer authorization denied");
        usedNonce[nonce]=true;products[id]=Product(productHash,msg.sender,uint64(block.timestamp));registeredCount++;
        emit PilotRegistered(id,msg.sender,nonce,productHash,releaseId,expiresAt,uint64(block.timestamp));
    }
}
