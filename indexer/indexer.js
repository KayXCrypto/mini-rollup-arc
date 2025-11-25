//  indexer/indexer.js 
require('dotenv').config();
const { ethers, JsonRpcProvider, Contract, Interface } = require('ethers');
const fs = require('fs/promises'); 
const path = require('path');

const { decodeBatchData } = require('../sequencer/processor'); 


//  Anchor Configuration 
const ANCHOR_TX_HASH = "0x94425417524c268a9bfc686d0de53b43f9ada25afa3386d9a0b4a613e20db75c"; 


//  General Configuration 
const ARC_RPC_URL = process.env.ARC_RPC_URL;
const ROLLUP_CORE_ADDRESS = process.env.ROLLUP_CORE_ADDRESS;
const CONTRACT_DEPLOY_BLOCK = 0; 
const BLOCK_STEP = 5000; 
const DATA_FILE = path.join(__dirname, 'rollup_data.json'); 

const ROLLUP_CORE_ABI = [
    "function postBatch(bytes32 _newStateRoot, bytes calldata _batchData) external",
    "event BatchPosted(uint256 indexed batchId, bytes32 indexed newStateRoot, address indexed poster, uint256 dataLength)"
];
const provider = new JsonRpcProvider(ARC_RPC_URL);
const rollupCoreInterface = new Interface(ROLLUP_CORE_ABI);
const rollupCoreContract = new Contract(ROLLUP_CORE_ADDRESS, ROLLUP_CORE_ABI, provider);

let rollupData = {
    lastIndexedBlock: CONTRACT_DEPLOY_BLOCK,
    batches: []
};


async function loadData() {
    try {
        const data = await fs.readFile(DATA_FILE, 'utf-8');
        rollupData = JSON.parse(data);
        console.log('Rollup data loaded from JSON file.');
    } catch (error) {
        if (error.code === 'ENOENT') {
            console.log('JSON file does not exist. Initializing new data structure.');
        } else {
            console.error('Error reading JSON file:', error.message);
        }
    }
}

async function saveData() {
    try {
        await fs.writeFile(DATA_FILE, JSON.stringify(rollupData, null, 2), 'utf-8');
    } catch (error) {
        console.error('Error writing JSON file:', error.message);
    }
}

//  Anchor Function 

async function getAnchorBlockNumber() {
    if (!ANCHOR_TX_HASH || ANCHOR_TX_HASH === '0x') {
        return CONTRACT_DEPLOY_BLOCK;
    }
    try {
        const receipt = await provider.getTransactionReceipt(ANCHOR_TX_HASH);
        if (receipt && receipt.blockNumber) {
            console.log(`\n🔗 Found Anchor Block for Batch 1: ${receipt.blockNumber}`);
            return Number(receipt.blockNumber); 
        }
    } catch (error) {
        console.error(`\n❌ Could not find Block Number for Anchor Tx Hash. Using Block ${CONTRACT_DEPLOY_BLOCK}.`);
    }
    return CONTRACT_DEPLOY_BLOCK;
}

//  Batch Processing Function 

async function processBatchEvent(log) {
    const txHash = log.transactionHash;
    const l1BlockNumber = log.blockNumber;

    if (rollupData.batches.some(b => b.txHash === txHash)) {
        return;
    }

    console.log(`\n[INDEXING] Found new Batch (Tx: ${txHash}) at Block ${l1BlockNumber}...`);

    try {
        const tx = await provider.getTransaction(txHash);
        if (!tx || !tx.data) throw new Error("Transaction data not found.");
        
        const receipt = await provider.getTransactionReceipt(txHash);
        if (!receipt || !receipt.logs || receipt.logs.length === 0) throw new Error("Receipt logs not found.");
        
        const parsedLog = rollupCoreInterface.parseLog(log);
        if (!parsedLog || parsedLog.name !== 'BatchPosted') return;

        const batchId = Number(parsedLog.args.batchId);
        const postedRoot = parsedLog.args.newStateRoot;
        const dataLength = Number(parsedLog.args.dataLength);
        
        // Decode Calldata to extract the compressed batch bytes
        const decodedCalldata = rollupCoreInterface.decodeFunctionData('postBatch', tx.data);
        const batchDataBytes = decodedCalldata[1]; 
        const batchDataHex = ethers.hexlify(batchDataBytes); 

        // Decode L2 transactions from the batch data
        const l2Transactions = decodeBatchData(batchDataHex).map(t => ({
            sender: t.sender,
            receiver: t.receiver,
            amount: t.amount.toString(),
        }));
        
        const newBatch = {
            batchId,
            postedRoot,
            txHash,
            dataLength,
            l1BlockNumber,
            poster: parsedLog.args.poster,
            timestamp: new Date().toISOString(),
            transactions: l2Transactions
        };

        rollupData.batches.unshift(newBatch); 
        rollupData.lastIndexedBlock = l1BlockNumber;
        await saveData();
        
        console.log(`    -> Indexing complete for Batch ID ${batchId}. Saved ${l2Transactions.length} L2 transactions.`);

    } catch (error) {
        console.error(`Error processing Batch ${txHash}:`, error.message);
    }
}

//  Indexer Core Logic 

async function startIndexer() {
    await loadData();
    const filter = rollupCoreContract.filters.BatchPosted;
    let startBlock;

    if (rollupData.batches.length === 0) {
        const anchorBlock = await getAnchorBlockNumber();
        startBlock = anchorBlock;
    } else {
        startBlock = rollupData.lastIndexedBlock + 1;
    }
    
    let lastIndexedBlock = startBlock; 
    console.log(`\n Starting Indexer `);
    const latestBlock = await provider.getBlockNumber();

    console.log(`Resuming scan from Block: ${lastIndexedBlock}`);
    console.log(`Current Block on network: ${latestBlock}`);

    let logs = [];
    let fromBlock = lastIndexedBlock;

    while (fromBlock <= latestBlock) {
        let toBlock = Math.min(fromBlock + BLOCK_STEP - 1, latestBlock);
        
        if (fromBlock > toBlock) break;

        console.log(`    -> Scanning Blocks: ${fromBlock} to ${toBlock} (Range: ${toBlock - fromBlock + 1})`);
        
        try {
            const batchLogs = await rollupCoreContract.queryFilter(filter, fromBlock, toBlock);
            logs = logs.concat(batchLogs);
            
            fromBlock = toBlock + 1;

        } catch (error) {
            console.error(`    ❌ RPC ERROR while scanning [${fromBlock} - ${toBlock}]: ${error.message}`);
            break; 
        }
    }
    
    console.log(`\nHistorical scan complete. Found a total of ${logs.length} Batches to Index.`);

    for (const log of logs) {
        await processBatchEvent(log);
    }

    if (logs.length > 0) {
        rollupData.lastIndexedBlock = Math.max(rollupData.lastIndexedBlock, logs[logs.length - 1].blockNumber);
        await saveData();
    }
    
    //  Real-time Listener 
    console.log(`\n Real-time Listener Mode `);
    rollupCoreContract.on(filter, async (log) => {
        await processBatchEvent(log);
    });
}

startIndexer();