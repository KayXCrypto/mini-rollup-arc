//  processor.js 
const { ethers } = require('ethers');

class L2StateModel {
    /** @type {Map<string, ethers.BigNumber>} balances */
    constructor() {
        this.balances = new Map(); 
        this.initializeMockBalances(); 
    }

    initializeMockBalances() {
        for (let i = 0; i < 50; i++) {
            const address = ethers.getAddress(`0x${(i + 1).toString(16).padStart(40, '0')}`);
            this.balances.set(address, ethers.toBigInt("100000000000000000000000000"));
        }
    }
    
    getBalance(address) {
        const checksumAddress = ethers.getAddress(address);
        return this.balances.get(checksumAddress) || ethers.toBigInt(0); 
    }
    
    setBalance(address, amount) {
        const checksumAddress = ethers.getAddress(address);
        this.balances.set(checksumAddress, amount);
    }

    calculateStateRoot() {
        const sortedKeys = Array.from(this.balances.keys()).sort();
        let combinedData = []; 
        
        for (const address of sortedKeys) {
            const balance = this.balances.get(address);
            if (balance > 0n) { 
                
                combinedData.push(ethers.getBytes(address)); 
                
                combinedData.push(ethers.toBeArray(ethers.toBeHex(balance, 32))); 
            }
        }
        
        return ethers.keccak256(ethers.concat(combinedData));
    }
}

/**
 * Giải mã dữ liệu lô bytes đã nén thành danh sách giao dịch L2.
 */
function decodeBatchData(batchDataHex) {
    // 1. CHUẨN HÓA: Đảm bảo chỉ có chuỗi hex 
    const data = batchDataHex.startsWith('0x') ? batchDataHex.substring(2) : batchDataHex;
    
    const txs = [];
    const TX_SIZE = 112; 

    if (data.length % TX_SIZE !== 0) {
        throw new Error(`Invalid batch data length: ${data.length}. Must be a multiple of ${TX_SIZE}.`);
    }

    for (let i = 0; i < data.length; i += TX_SIZE) {
       
        const senderHex = '0x' + data.substring(i, i + 40);
        const receiverHex = '0x' + data.substring(i + 40, i + 80);
        const amountHex = '0x' + data.substring(i + 80, i + 112); 
        
        txs.push({
            sender: ethers.getAddress(senderHex),
            receiver: ethers.getAddress(receiverHex),
            amount: ethers.toBigInt(amountHex) 
        });
    }
    return txs;
}

function encodeBatchData(transactions) {
    let hexData = '0x';
    for (const tx of transactions) {
        const senderHex = tx.sender.substring(2);
        const receiverHex = tx.receiver.substring(2);
        const amountHex = ethers.toBeHex(tx.amount, 16).substring(2); // 16 bytes
        hexData += senderHex + receiverHex + amountHex;
    }
    return hexData;
}

function processBatch(stateModel, transactions) {
    for (const tx of transactions) {
        const senderBalance = stateModel.getBalance(tx.sender);
        const amount = tx.amount;
        
        if (senderBalance >= amount) { 
            stateModel.setBalance(tx.sender, senderBalance - amount);
            const receiverBalance = stateModel.getBalance(tx.receiver);
            stateModel.setBalance(tx.receiver, receiverBalance + amount);
        }
    }
}

module.exports = {
    L2StateModel,
    encodeBatchData,
    processBatch,
    decodeBatchData 
};